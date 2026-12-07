import imageCompression from 'browser-image-compression';
import { supabase } from './supabase';

export interface CompressedImageResult {
  file: File;
  previewUrl: string;
}

/** Типы, которые принимает бакет question-images (allowed_mime_types в Storage) */
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
/** Потолок бакета question-images (file_size_limit): больше сервер не примет */
export const UPLOAD_MAX_BYTES = 5 * 1024 * 1024;
/** Больше этого исходник даже не пробуем сжимать: браузер может зависнуть, а такой рисунок вопросу не нужен */
export const INPUT_MAX_BYTES = 25 * 1024 * 1024;

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} МБ`;

/** Проверка до сжатия: только картинки и не огромные. Ошибка — понятным текстом для пользователя. */
export function checkImageInput(file: { type: string; size: number }): void {
  if (file.type && !file.type.startsWith('image/')) {
    throw new Error('Можно вставлять только рисунки (PNG, JPEG, WebP, GIF).');
  }
  if (file.size > INPUT_MAX_BYTES) {
    throw new Error(`Рисунок слишком большой (${mb(file.size)}). Уменьшите его до ${mb(INPUT_MAX_BYTES)} и вставьте заново.`);
  }
}

/** Проверка того, что уходит на сервер: тип из списка бакета и размер до 5 МБ */
export function checkImageUpload(file: { type: string; size: number }): void {
  if (!(UPLOAD_TYPES as readonly string[]).includes(file.type)) {
    throw new Error('Рисунок в формате, который сайт не хранит. Сохраните его как PNG или JPEG и вставьте заново.');
  }
  if (file.size > UPLOAD_MAX_BYTES) {
    throw new Error(`Рисунок после сжатия всё ещё больше ${mb(UPLOAD_MAX_BYTES)}. Уменьшите его и вставьте заново.`);
  }
}

/**
 * Оптимизирует и сжимает изображение перед загрузкой в Supabase Storage
 */
export async function compressImage(file: File): Promise<File> {
  checkImageInput(file);
  const options = {
    maxSizeMB: 0.5, // Максимум 500 КБ
    maxWidthOrHeight: 1200, // Максимум 1200px по ширине/высоте
    // Без web-worker: иначе библиотека подгружает свой код с cdn.jsdelivr.net (лишний внешний скрипт, его запрещает CSP)
    useWebWorker: false,
    fileType: 'image/webp' as const,
  };

  try {
    return await imageCompression(file, options);
  } catch (error) {
    // Формат, который браузер не читает (EMF/WMF из старых файлов Word), нельзя загружать под видом webp:
    // в банке и билетах получилась бы битая картинка
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) {
      throw new Error('Рисунок в формате, который браузер не открывает (например, EMF/WMF из Word). Сохраните его как PNG или JPEG и вставьте заново.');
    }
    console.warn('Ошибка сжатия, используем исходный файл:', error);
    return file;
  }
}

/**
 * Загружает изображение в бакет question-images в Supabase Storage
 * и возвращает публичный URL.
 */
export async function uploadQuestionImage(file: File): Promise<string> {
  const compressed = await compressImage(file);
  checkImageUpload(compressed);
  // Если сжать не удалось, уходит исходник: тип и расширение — его собственные, а не webp
  const ext = compressed.type.split('/')[1].replace('jpeg', 'jpg');
  const fileName = `${crypto.randomUUID()}.${ext}`;
  const filePath = `questions/${fileName}`;

  const { error } = await supabase.storage
    .from('question-images')
    .upload(filePath, compressed, {
      contentType: compressed.type,
      cacheControl: '31536000', // 1 год кэша
      upsert: false,
    });

  if (error) {
    throw new Error(`Ошибка загрузки изображения: ${error.message}`);
  }

  const { data } = supabase.storage
    .from('question-images')
    .getPublicUrl(filePath);

  return data.publicUrl;
}
