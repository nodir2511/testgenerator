import { describe, it, expect } from 'vitest';
import { createKeepAwake, type WakeLockApi, type WakeSentinel } from '../src/exam/keepAwake';

/** Телефон понарошку: выдаёт удержание экрана, может отказать, может сам его снять (как при сворачивании страницы) */
function fakePhone(opts: { deny?: boolean } = {}) {
  const state = { requests: 0, held: 0, deny: opts.deny === true, visible: true };
  const drops: (() => void)[] = [];
  const api: WakeLockApi = {
    async request() {
      state.requests++;
      if (state.deny) throw new Error('NotAllowedError');
      state.held++;
      let live = true;
      let onRelease: (() => void) | undefined;
      const drop = () => { if (!live) return; live = false; state.held--; onRelease?.(); };
      drops.push(drop);
      const sentinel: WakeSentinel = {
        async release() { drop(); },
        addEventListener(_type, cb) { onRelease = cb; },
      };
      return sentinel;
    },
  };
  return { api, state, isVisible: () => state.visible, systemRelease: () => drops.forEach((d) => d()) };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe('экран не гаснет во время билета', () => {
  it('удерживает экран с начала билета', async () => {
    const phone = fakePhone();
    const keep = createKeepAwake(phone.api, phone.isVisible);
    keep.refresh();
    await settle();
    expect(phone.state.held).toBe(1);
    expect(keep.active).toBe(true);
  });

  it('не просит второй раз, пока экран уже удержан или запрос ещё идёт', async () => {
    const phone = fakePhone();
    const keep = createKeepAwake(phone.api, phone.isVisible);
    keep.refresh();
    keep.refresh();
    await settle();
    keep.refresh();
    await settle();
    expect(phone.state.requests).toBe(1);
    expect(phone.state.held).toBe(1);
  });

  it('после возвращения на страницу берёт удержание заново: телефон снимает его сам, когда страницу сворачивают', async () => {
    const phone = fakePhone();
    const keep = createKeepAwake(phone.api, phone.isVisible);
    keep.refresh();
    await settle();
    phone.state.visible = false;
    phone.systemRelease();
    expect(keep.active).toBe(false);
    keep.refresh(); // страница ещё скрыта: телефон отказал бы
    await settle();
    expect(phone.state.requests).toBe(1);
    phone.state.visible = true;
    keep.refresh();
    await settle();
    expect(phone.state.held).toBe(1);
    expect(keep.active).toBe(true);
  });

  it('отказ телефона не ломает билет, следующая попытка — при следующем нажатии', async () => {
    const phone = fakePhone({ deny: true });
    const keep = createKeepAwake(phone.api, phone.isVisible);
    keep.refresh();
    await settle();
    expect(keep.active).toBe(false);
    phone.state.deny = false;
    keep.refresh();
    await settle();
    expect(keep.active).toBe(true);
  });

  it('когда билет закончен, экран отпускается и больше не удерживается', async () => {
    const phone = fakePhone();
    const keep = createKeepAwake(phone.api, phone.isVisible);
    keep.refresh();
    await settle();
    keep.stop();
    await settle();
    expect(phone.state.held).toBe(0);
    keep.refresh();
    await settle();
    expect(phone.state.held).toBe(0);
    expect(phone.state.requests).toBe(1);
  });

  it('билет закончили, пока телефон ещё отвечал на запрос, — экран всё равно отпущен', async () => {
    const phone = fakePhone();
    const keep = createKeepAwake(phone.api, phone.isVisible);
    keep.refresh();
    keep.stop();
    await settle();
    expect(phone.state.held).toBe(0);
    expect(keep.active).toBe(false);
  });

  it('телефон без такой возможности: ничего не происходит и ничего не падает', async () => {
    const keep = createKeepAwake(undefined, () => true);
    keep.refresh();
    await settle();
    expect(keep.active).toBe(false);
    keep.stop();
  });
});
