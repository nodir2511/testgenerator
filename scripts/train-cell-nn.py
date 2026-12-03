# Обучение сети, которая читает цифру по серой вырезке всей клетки (28×32, cellGray в recognize.ts), и запись
# src/lib/omr/cellWeights.generated.ts. Сеть задаёт ARCH: число — свёртка 3×3 с полями (+ нормировка порции, при записи
# она вливается в веса свёртки) и ReLU, 'P' — максимум 2×2; затем FC → 10. Её же считает predictDigitNnCell в digitNn.ts.
# Обучение в два шага:
#   1) предобучение на открытой базе MNIST (70 000 рукописных цифр), вклеенных в «клетку бланка»: цифра разного размера,
#      места и толщины, линии рамки по краям, шум (synth) — так сеть видит тысячи почерков, а не только наши;
#   2) дообучение на своих клетках scripts/real-cells.json (обезличенные вырезки с меткой и пачкой, без фото и имён):
#      в каждой порции половина своих (со случайным поворотом, наклоном, растяжением, сдвигом и контрастом) и половина MNIST.
# Нужны python с numpy и PyTorch (с видеокартой: pip install torch --index-url https://download.pytorch.org/whl/cu128).
# MNIST лежит в scratch/mnist (в git не идёт); если его нет, скрипт сам скачает 4 файла (~11 МБ) с зеркала PyTorch.
#   python scripts/train-cell-nn.py                      — обучение на всём, запись весов
#   python scripts/train-cell-nn.py --holdout batch-9    — честная проверка: пачка в обучение не идёт, веса не пишутся
#   python scripts/train-cell-nn.py --all-holdouts       — все пачки по очереди, сумма верных
#   ... --all-holdouts --folds 5                        — быстрый вариант: пачки в 5 групп, откладывается группа целиком (≈ в 4 раза быстрее)
#   ... --all-holdouts --probs файл.json                 — заодно записать вероятности отложенных цифр (для порога уверенности)
#   --drop batch-20 — убрать пачки из данных (сравнение «с новыми цифрами и без»); на Mac с M-процессором считает видеоядро (mps).
#   --seed N — начальное число (по умолчанию 42); наборы данных сравнивают по сумме нескольких чисел (1, 2, 3).
import base64, gzip, json, math, os, sys, time, urllib.request
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as Fn

HERE = os.path.dirname(os.path.abspath(__file__))
MNIST_DIR = os.path.normpath(os.path.join(HERE, '..', 'scratch', 'mnist'))
MNIST_URL = 'https://ossci-datasets.s3.amazonaws.com/mnist/'
H, W = 32, 28
ARCH, FC, OUT = (16, 16, 'P', 32, 32, 'P', 64, 'P'), 96, 10   # было (12, 12, 'P', 24, 24, 'P', 48, 'P'), 64: на отложенных пачках 63 ошибки вместо 77
if os.environ.get('CELL_ARCH'):  # опыты: CELL_ARCH=16,16,P,32,32,P,64,P CELL_FC=96
    ARCH = tuple('P' if t == 'P' else int(t) for t in os.environ['CELL_ARCH'].split(',')); FC = int(os.environ.get('CELL_FC', FC))
SHAPES = float(os.environ.get('CELL_SHAPES', 0))  # опыты: доля 1 и 7 из MNIST, которым дорисовывают «флажок», «основание», «перекладину»
DROP, SMOOTH = 0.3, 0.1                      # выключение нейронов перед выходом; сглаживание меток
PRE_STEPS, PRE_BATCH, PRE_LR = 4000, 256, 0.003   # предобучение на MNIST-клетках
EPOCHS, BATCH, LR, SYNTH = 60, 64, 0.003, 0.5     # дообучение: проходов по своим, порция, доля MNIST в порции
# Видеокарта NVIDIA (cuda), иначе видеоядро Apple (mps, Mac на M-процессоре), иначе процессор; --cpu — всегда процессор
DEV = torch.device('cpu' if '--cpu' in sys.argv else 'cuda' if torch.cuda.is_available()
                   else 'mps' if torch.backends.mps.is_available() else 'cpu')

def arg(name, default=None):
    return sys.argv[sys.argv.index(name) + 1] if name in sys.argv else default

def norm(g):
    """Серое (тёмные чернила) → 0…1: фон (85-й процентиль) в ноль, самое тёмное в единицу, размах не меньше 40."""
    g = g.astype(np.float32); bg = np.percentile(g, 85, axis=(1, 2), keepdims=True); lo = g.min(axis=(1, 2), keepdims=True)
    return np.clip((bg - g) / np.maximum(40, bg - lo), 0, 1)

def load():
    real = json.load(open(os.path.join(HERE, 'real-cells.json'), encoding='utf-8'))
    X = norm(np.array([np.frombuffer(base64.b64decode(r['g']), np.uint8).reshape(H, W) for r in real]))
    return X, np.array([r['d'] for r in real]), np.array([r['batch'] for r in real])

def load_mnist():
    os.makedirs(MNIST_DIR, exist_ok=True); xs = []; ys = []
    for p in ('train', 't10k'):
        fi, fl = p + '-images-idx3-ubyte.gz', p + '-labels-idx1-ubyte.gz'
        for f in (fi, fl):
            if not os.path.exists(os.path.join(MNIST_DIR, f)):
                print('Скачиваю ' + MNIST_URL + f, flush=True); urllib.request.urlretrieve(MNIST_URL + f, os.path.join(MNIST_DIR, f))
        xs.append(np.frombuffer(gzip.open(os.path.join(MNIST_DIR, fi)).read(), np.uint8, offset=16).reshape(-1, 28, 28))
        ys.append(np.frombuffer(gzip.open(os.path.join(MNIST_DIR, fl)).read(), np.uint8, offset=8))
    if os.environ.get('CELL_ARDIS'):  # опыты: CELL_ARDIS=scratch/ardis/train.npz — добавить рукописные цифры ARDIS (28×28, как MNIST)
        z = np.load(os.path.join(HERE, '..', os.environ['CELL_ARDIS'])); xs.append(z['X']); ys.append(z['y'].astype(np.uint8))
    return torch.from_numpy(np.concatenate(xs)).to(DEV), torch.from_numpy(np.concatenate(ys)).long().to(DEV)

def affine(x, g, rot, shear, sc, shift):
    """Случайное аффинное искажение порции (N,1,h,w) → (N,1,H,W): поворот, наклон, масштаб sc (N,2), сдвиг shift (N,2) в пикселях."""
    n = len(x); a = torch.randn(n, device=DEV, generator=g) * rot; sh = torch.randn(n, device=DEV, generator=g) * shear
    R = torch.stack([torch.cos(a), -torch.sin(a), torch.sin(a), torch.cos(a)], 1).view(n, 2, 2)
    S = torch.zeros(n, 2, 2, device=DEV); S[:, 0, 0] = 1; S[:, 1, 1] = 1; S[:, 0, 1] = sh
    M = (R @ S @ torch.diag_embed(1 / sc)) * torch.tensor([[1, H / W], [W / H, 1]], device=DEV)  # клетка не квадратная
    t = -(M @ (shift * torch.tensor([2 / W, 2 / H], device=DEV)).unsqueeze(2))
    grid = Fn.affine_grid(torch.cat([M, t], 2), (n, 1, H, W), align_corners=False)
    return Fn.grid_sample(x, grid, mode='bilinear', padding_mode='zeros', align_corners=False)

def strokes(x, y, g):
    """MNIST (N,28,28) 0…1: у единиц дорисовать «флажок» и «основание», у семёрок «перекладину» — как пишут на бланках."""
    n = len(x); r = lambda *sh: torch.rand(*sh, device=DEV, generator=g)
    ink = (x > 0.4).float(); rows = ink.amax(2) > 0; idx = torch.arange(28, device=DEV).float()
    top = torch.where(rows, idx, torch.full_like(idx, 99)).amin(1); bot = torch.where(rows, idx, torch.full_like(idx, -1)).amax(1)
    cx = lambda yy: (ink[torch.arange(n), yy.long().clamp(0, 27)] * idx).sum(1) / ink[torch.arange(n), yy.long().clamp(0, 27)].sum(1).clamp(min=1)
    ys_ = idx.view(1, 28, 1); xs_ = idx.view(1, 1, 28); out = x.clone()
    def seg(x0, y0, x1, y1, th):  # отрезок (N) → маска (N,28,28)
        dx, dy = (x1 - x0), (y1 - y0); L2 = (dx * dx + dy * dy).clamp(min=1e-3)
        t = (((xs_ - x0.view(-1, 1, 1)) * dx.view(-1, 1, 1) + (ys_ - y0.view(-1, 1, 1)) * dy.view(-1, 1, 1)) / L2.view(-1, 1, 1)).clamp(0, 1)
        d = torch.sqrt((xs_ - (x0.view(-1, 1, 1) + t * dx.view(-1, 1, 1))) ** 2 + (ys_ - (y0.view(-1, 1, 1) + t * dy.view(-1, 1, 1))) ** 2)
        return (1 - (d - th.view(-1, 1, 1) / 2).clamp(0, 1))
    one = (y == 1) & (r(n) < SHAPES); seven = (y == 7) & (r(n) < SHAPES)
    xt = cx(top); L = 4 + 5 * r(n); flag = seg(xt, top, xt - L, top + L * (0.5 + 0.8 * r(n)), 1.5 + 1.0 * r(n))
    xb = cx(bot); W2 = 3 + 3 * r(n); base = seg(xb - W2, bot, xb + W2, bot, 1.5 + 1.0 * r(n)) * (r(n) < 0.35).float().view(-1, 1, 1)
    ym = top + (bot - top) * (0.45 + 0.2 * r(n)); xm = cx(ym); B2 = 3 + 3 * r(n); bar = seg(xm - B2, ym, xm + B2, ym, 1.5 + 1.0 * r(n))
    out = torch.where(one.view(-1, 1, 1), torch.maximum(out, torch.maximum(flag, base)), out)
    return torch.where(seven.view(-1, 1, 1), torch.maximum(out, bar), out)

def augment(x, g):
    """Свои клетки (N,H,W): поворот, наклон, растяжение, сдвиг, бледнее или жирнее."""
    n = len(x); sc = torch.exp(torch.randn(n, 2, device=DEV, generator=g) * 0.08)
    y = affine(x[:, None], g, 0.10, 0.14, sc, torch.randn(n, 2, device=DEV, generator=g) * 1.2)[:, 0]
    return y.clamp(0, 1) ** torch.exp(torch.randn(n, 1, 1, device=DEV, generator=g) * 0.25)

def synth(mx, g):
    """MNIST (N,28,28) → клетки (N,H,W) как на бланке: цифра разного размера, места и толщины, линии рамки, шум."""
    n = len(mx); r = lambda *s: torch.rand(*s, device=DEV, generator=g)
    hgt = 0.55 + 0.50 * r(n); asp = torch.exp(torch.randn(n, device=DEV, generator=g) * 0.15)
    sc = torch.stack([hgt * asp * 0.9, hgt], 1).clamp(0.3, 1.5)
    x = affine(mx.float()[:, None] / 255, g, 0.12, 0.20, sc, torch.randn(n, 2, device=DEV, generator=g) * 2.5)
    t = 0.30 + r(n, 1, 1, 1) * 0.55; x = ((x - t) / (1 - t)).clamp(0, 1)                    # тоньше штрих
    fat = (r(n, 1, 1, 1) < 0.08).float(); x = fat * Fn.max_pool2d(x, 3, 1, 1) + (1 - fat) * x  # изредка жирный
    x = x * (0.25 + 0.75 * r(n, 1, 1, 1))                                                     # бледный карандаш … чёрная ручка
    ys = torch.arange(H, device=DEV).view(1, H, 1).float(); xs = torch.arange(W, device=DEV).view(1, 1, W).float()
    fr = torch.zeros(n, H, W, device=DEV)
    for side in range(4):  # линии рамки у краёв: у каждой стороны своя вероятность, место, толщина, чернота и наклон
        on = (r(n, 1, 1) < 0.85).float(); pos = r(n, 1, 1) * 4.0 - 0.5; th = 0.6 + r(n, 1, 1) * 1.6; ink = 0.25 + 0.75 * r(n, 1, 1)
        tilt = (r(n, 1, 1) - 0.5) * 0.08; c, o, L = (ys, xs, H) if side < 2 else (xs, ys, W)
        p = pos if side % 2 == 0 else L - 1 - pos
        fr = torch.maximum(fr, on * ink * (1 - (torch.abs(c - p - tilt * (o - 14)) - th / 2).clamp(0, 1)))
    x = torch.maximum(x[:, 0], fr)
    blur = (r(n, 1, 1) < 0.25).float(); x = blur * Fn.avg_pool2d(x[:, None], 3, 1, 1)[:, 0] + (1 - blur) * x
    x = (x + torch.randn(n, H, W, device=DEV, generator=g) * 0.03 * r(n, 1, 1)).clamp(0, 1)
    return x / x.amax((1, 2), keepdim=True).clamp(min=0.3)

class Net(nn.Module):
    def __init__(s):
        super().__init__(); L = []; c = 1; h, w = H, W
        for t in ARCH:
            if t == 'P': L.append(nn.MaxPool2d(2)); h //= 2; w //= 2
            else: L += [nn.Conv2d(c, t, 3, padding=1, bias=False), nn.BatchNorm2d(t), nn.ReLU()]; c = t
        s.conv = nn.Sequential(*L); s.fc1 = nn.Linear(c * h * w, FC); s.fc2 = nn.Linear(FC, OUT)
    def forward(s, x):  # x: (N,H,W)
        x = s.conv(x[:, None]).permute(0, 2, 3, 1).flatten(1)  # порядок признаков (строка, столбец, канал), как в digitNn.ts
        return s.fc2(Fn.dropout(Fn.relu(s.fc1(x)), DROP, s.training))
    def export(s):
        """Веса в раскладке digitNn.ts: у свёртки K[(i*3+j)*cin + c, cout] и сдвиг (нормировка порции влита), у слоёв W[вход, выход]."""
        t = lambda w: w.detach().cpu().numpy().astype(np.float64); out = []; mods = list(s.conv)
        for i, m in enumerate(mods):
            if isinstance(m, nn.Conv2d):
                bn = mods[i + 1]; k = t(bn.weight) / np.sqrt(t(bn.running_var) + bn.eps)
                out += [(t(m.weight) * k[:, None, None, None]).transpose(2, 3, 1, 0).reshape(-1, m.out_channels), t(bn.bias) - t(bn.running_mean) * k]
        return out + [t(s.fc1.weight).T, t(s.fc1.bias), t(s.fc2.weight).T, t(s.fc2.bias)]

def run(net, steps, lr, batch):
    """Обучение: AdamW, разгон 5 % шагов и спад по косинусу."""
    opt = torch.optim.AdamW(net.parameters(), lr=lr, weight_decay=0); net.train()
    for i in range(steps):
        for pg in opt.param_groups: pg['lr'] = lr * min(1, (i + 1) / (0.05 * steps + 1)) * 0.5 * (1 + math.cos(math.pi * i / steps))
        x, y = batch(); loss = Fn.cross_entropy(net(x), y, label_smoothing=SMOOTH)
        opt.zero_grad(set_to_none=True); loss.backward(); opt.step()

@torch.no_grad()
def probs(net, X):
    net.eval(); return torch.softmax(net(torch.from_numpy(X).to(DEV)), 1).cpu().numpy()

class Trainer:
    """Предобучение одно на начальное число; дообучение — отдельно для каждого набора своих клеток."""
    def __init__(s, seed):
        torch.manual_seed(seed); s.g = torch.Generator(device=DEV).manual_seed(seed); s.MX, s.MY = load_mnist()
        net = Net().to(DEV); run(net, PRE_STEPS, PRE_LR, lambda: s.sbatch(PRE_BATCH)); s.state = {k: v.clone() for k, v in net.state_dict().items()}
    def sbatch(s, n):
        j = torch.randint(0, len(s.MX), (n,), device=DEV, generator=s.g); mx = s.MX[j]
        if SHAPES: mx = (strokes(mx.float() / 255, s.MY[j], s.g).clamp(0, 1) * 255).to(torch.uint8)
        return synth(mx, s.g), s.MY[j]
    def fit(s, X, Y):
        net = Net().to(DEV); net.load_state_dict(s.state); tx = torch.from_numpy(X).to(DEV); ty = torch.from_numpy(Y).long().to(DEV)
        nr = max(1, round(BATCH * (1 - SYNTH))); ns = BATCH - nr
        def batch():
            j = torch.randint(0, len(tx), (nr,), device=DEV, generator=s.g); x, y = augment(tx[j], s.g), ty[j]
            if ns: sx, sy = s.sbatch(ns); x, y = torch.cat([x, sx]), torch.cat([y, sy])
            return x, y
        run(net, EPOCHS * len(tx) // nr, LR, batch); return net

def main():
    seed = int(arg('--seed', 42)); holdout = arg('--holdout'); t0 = time.time()
    X, Y, B = load()
    if arg('--drop'):  # --drop batch-20[,batch-19] — пачки совсем убрать (сравнить «с новыми цифрами и без»)
        keep = ~np.isin(B, arg('--drop').split(',')); X, Y, B = X[keep], Y[keep], B[keep]
    print(f'Устройство: {DEV}' + (f' ({torch.cuda.get_device_name(0)})' if DEV.type == 'cuda' else ''), flush=True)
    tr = Trainer(seed); print(f'Предобучение на MNIST: {PRE_STEPS} шагов  [{time.time() - t0:.0f} с]', flush=True)
    if '--all-holdouts' in sys.argv:
        ok = n = 0; out = []
        names = sorted(set(B)); groups = [[b] for b in names]
        if arg('--folds'):  # быстрый режим: пачки делят на N групп поровну по числу цифр (--folds 5 — в 4 раза быстрее), группа откладывается целиком
            groups = [[] for _ in range(int(arg('--folds')))]; load_ = [0] * len(groups)
            for b in sorted(names, key=lambda b: -int((B == b).sum())):
                j = load_.index(min(load_)); groups[j].append(b); load_[j] += int((B == b).sum())
        for grp in groups:
            te = np.isin(B, grp); P = probs(tr.fit(X[~te], Y[~te]), X[te]); k = int((P.argmax(1) == Y[te]).sum()); ok += k; n += int(te.sum())
            print(f'{",".join(grp)}: {k} из {int(te.sum())} ({100 * k / te.sum():.0f}%)', flush=True)
            out += [{'b': bb, 'd': int(y), 'p': [round(float(v), 5) for v in r]} for bb, y, r in zip(B[te], Y[te], P)]
        print(f'Сумма (seed {seed}): {ok} из {n} = {100 * ok / n:.1f}%  [{time.time() - t0:.0f} с]')
        if arg('--probs'): json.dump(out, open(arg('--probs'), 'w'))
        return
    te = B == holdout
    print(f'Своих клеток в обучении: {int((~te).sum())}' + (f', отложено для проверки ({holdout}): {int(te.sum())}' if holdout else ''), flush=True)
    net = tr.fit(X[~te], Y[~te]); vX, vY = (X[te], Y[te]) if holdout else (X, Y)
    ok = int((probs(net, vX).argmax(1) == vY).sum())
    print(f'Точность = {100 * ok / len(vX):.1f}% ({ok} из {len(vX)})' + ('' if holdout else ' — на обучающих, не честная') + f'  [{time.time() - t0:.0f} с]', flush=True)
    if holdout:
        print('Режим проверки (--holdout): веса не записаны.'); return
    b64 = base64.b64encode(np.concatenate([w.astype('<f2').ravel() for w in net.export()]).tobytes()).decode()
    print(f'Размер весов: {len(b64)} символов base64 (~{len(b64) / 1024:.1f} КБ)')
    target = arg('--out') or os.path.normpath(os.path.join(HERE, '..', 'src', 'lib', 'omr', 'cellWeights.generated.ts'))
    conv = ', '.join('0' if t == 'P' else str(t) for t in ARCH)
    with open(target, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// Автоматически сгенерированные веса сети цифр по серой клетке (%d×%d; свёртки 3×3: %s, 0 — максимум 2×2; → %d → %d)\n' % (W, H, conv, FC, OUT))
        f.write('// Числа половинной точности (16 бит). Запуск сборщика: python scripts/train-cell-nn.py\n\n')
        f.write('export const CELL_NN_CONFIG = { w: %d, h: %d, conv: [%s], fc: %d, out: %d } as const;\n' % (W, H, conv, FC, OUT))
        f.write('export const CELL_NN_WEIGHTS_BASE64 = "%s";\n' % b64)
    print('Сохранено в ' + target)
    if '--check' in sys.argv:  # вероятности первых клеток — сверить с predictDigitNnCell
        json.dump(probs(net, X[:200]).round(5).tolist(), open(target + '.check.json', 'w'))

if __name__ == '__main__':
    main()
