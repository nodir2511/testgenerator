// Проверка рисунков перед загрузкой в бакет question-images (типы и потолок — как в настройках Storage)
import { describe, expect, it } from 'vitest';
import { checkImageInput, checkImageUpload, INPUT_MAX_BYTES, UPLOAD_MAX_BYTES } from '../src/lib/imageCompression';

describe('рисунки вопросов: проверка до сжатия', () => {
  it('пропускает обычную картинку и файл без типа (вставка из Word)', () => {
    expect(() => checkImageInput({ type: 'image/png', size: 1000 })).not.toThrow();
    expect(() => checkImageInput({ type: '', size: 1000 })).not.toThrow();
  });
  it('не пропускает не-картинку', () => {
    expect(() => checkImageInput({ type: 'text/html', size: 10 })).toThrow(/только рисунки/);
    expect(() => checkImageInput({ type: 'image/svg+xml', size: 10 })).not.toThrow(); // SVG отсеет проверка перед загрузкой
  });
  it('не пропускает огромный исходник', () => {
    expect(() => checkImageInput({ type: 'image/jpeg', size: INPUT_MAX_BYTES + 1 })).toThrow(/слишком большой/);
  });
});

describe('рисунки вопросов: проверка перед загрузкой', () => {
  it('пропускает типы бакета до 5 МБ', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif']) {
      expect(() => checkImageUpload({ type, size: UPLOAD_MAX_BYTES })).not.toThrow();
    }
  });
  it('не пропускает SVG, HTML и прочее (SVG может нести скрипт)', () => {
    expect(() => checkImageUpload({ type: 'image/svg+xml', size: 10 })).toThrow(/формате/);
    expect(() => checkImageUpload({ type: 'text/html', size: 10 })).toThrow(/формате/);
  });
  it('не пропускает больше 5 МБ', () => {
    expect(() => checkImageUpload({ type: 'image/webp', size: UPLOAD_MAX_BYTES + 1 })).toThrow(/больше 5 МБ/);
  });
});
