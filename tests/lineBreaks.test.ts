import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Document, Packer, Paragraph } from 'docx';
import JSZip from 'jszip';
import { FormattedText } from '../src/components/FormulaEditor';
import { parseFormattedTextRuns } from '../src/lib/docxExport';

const bayt = 'Байт:\n<i>Абр агар оби зиндагӣ борад,\nҲаргиз аз шохи бед бар нахӯрӣ.</i>';

describe('перенос строки в тексте вопроса', () => {
  it('на экране каждая строка бейта начинается с новой строки', () => {
    const html = renderToStaticMarkup(createElement(FormattedText, { text: bayt }));
    expect(html.match(/<br\/>/g)).toHaveLength(2);
    expect(html).toContain('<em>Абр агар оби зиндагӣ борад,<br/>Ҳаргиз аз шохи бед бар нахӯрӣ.</em>');
  });

  it('в Word — настоящий разрыв строки, курсив сохраняется', async () => {
    const doc = new Document({ sections: [{ children: [new Paragraph({ children: parseFormattedTextRuns(bayt) })] }] });
    const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
    const xml = await zip.file('word/document.xml')!.async('string');
    expect(xml.match(/<w:br\/>/g)).toHaveLength(2);
    expect(xml).not.toContain('\nҲаргиз');
  });
});
