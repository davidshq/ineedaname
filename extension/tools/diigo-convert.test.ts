// @vitest-environment node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { convert, convertFolder, highlightId, readApi, readCsv } from './diigo-convert';

const DAY = '2020/01/02 03:04:05 +0000';
const highlight = (content: string, comments: string[] = [], created_at = DAY, commented = DAY) =>
  ({ content, created_at, user: 'x', comments: comments.map((c) => ({ content: c, created_at: commented, user: 'x' })) });
const bookmark = (url: string, annotations: unknown[], more = {}) =>
  ({ url, title: 'A page', desc: '', tags: 'no_tag', shared: 'yes', readlater: 'no', created_at: DAY, annotations, ...more });
const api = (...bookmarks: unknown[]) => readApi(JSON.stringify(bookmarks), '000000.json');

const HEADER = 'title,url,tags,description,comments,annotations,created_at\n';
const PDF = 'https://www.diigo.com/item/pdf/made-up';
const csvRow = (url: string, annotations: string) => `"A ""file"", stored",${url},"one,two words",,,"${annotations.replaceAll('"', '""')}",2019-05-06 07:08:09\n`;

let folder: string;
beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'diigo-convert-'));
});
afterEach(() => fs.rmSync(folder, { recursive: true }));

it('keeps details, markup, dates and comments as Diigo gave them', () => {
  const { file } = convert(api(bookmark('https://example.com/a', [highlight('<b>Bold</b> &amp; plain ', [' A comment '])], { desc: 'About', tags: 'one, two', shared: 'no' })), []);
  expect(file).toMatchObject({ format: 'ineedaname-import', version: 1, source: 'diigo' });
  expect(file.pages).toEqual([{
    url: 'https://example.com/a', title: 'A page', description: 'About', tags: ['one', 'two'], private: true, saved: '2020-01-02T03:04:05.000Z',
    annotations: [{ id: expect.any(String), quote: '<b>Bold</b> &amp; plain ', note: 'A comment', created: '2020-01-02T03:04:05.000Z', edited: '2020-01-02T03:04:05.000Z', original: { place: 1 } }],
  }]);
});

it('makes the same id for ever', () => {
  // Printed by: printf 'example.com/a\nSome <b>words</b>' | sha256sum
  const id = '86fd1d3478ef68c1066a734770efcfa3cb8ed293d95768befc375a1f8230cde7';
  expect(highlightId('example.com/a', ' Some \n <b>words</b>', [])).toBe(id);
  expect(convert(api(bookmark('http://www.example.com/a/', [highlight('Some <b>words</b>')])), []).file.pages[0]?.annotations[0]?.id).toBe(id);
});

it('makes repeats one, with the earliest date and every different comment', () => {
  const { file, counts } = convert(api(
    bookmark('https://example.com/a', [highlight('Same  words', ['First']), highlight('Other')]),
    bookmark('https://example.com/b', [highlight('Same words')]),
    bookmark('http://example.com/a/', [highlight('Same words', ['Second'], '2018/01/01 00:00:00 +0000', '2021/01/01 00:00:00 +0000'), highlight('Same words', ['First']), highlight('New')]),
  ), []);
  expect(file.pages.map((p) => p.annotations.map((a) => [a.quote, a.note, a.created?.slice(0, 4), a.edited?.slice(0, 4), a.original.place]))).toEqual([
    [['Same  words', 'First\n\nSecond', '2018', '2021', 1], ['Other', '', '2020', undefined, 2]],
    [['Same words', '', '2020', undefined, 1]],
    [['New', '', '2020', undefined, 3]],
  ]);
  // Diigo writes no_tag on these.
  expect(file.pages[0]?.tags).toEqual([]);
  expect(counts).toMatchObject({ bookmarks: 3, pages: 3, highlights: 6, repeats: 2, empty: 0, written: 4, notes: 1, edited: 1, undated: 0 });
});

it('keeps separate comments without text apart, and leaves out what is empty', () => {
  const { file, counts } = convert(api(
    bookmark('https://example.com/a', [highlight('', ['One']), highlight(' ', ['Two']), highlight('One'), highlight('', [' ']), highlight('')]),
    bookmark('https://example.com/empty', [highlight('')]),
    bookmark('https://example.com/none', []),
  ), []);
  expect(file.pages.map((p) => p.annotations.map((a) => a.quote.trim() || a.note))).toEqual([['One', 'Two', 'One']]);
  expect(new Set(file.pages[0]?.annotations.map((a) => a.id)).size).toBe(3);
  expect(counts).toMatchObject({ highlights: 6, empty: 3, written: 3, pages: 1 });
});

it('marks pages to read later for the inbox, with or without highlights', () => {
  const { file, counts } = convert(api(
    bookmark('https://example.com/a', [highlight('Words')], { readlater: 'yes' }),
    bookmark('https://example.com/b', [], { readlater: 'yes' }),
    bookmark('https://example.com/c', [highlight('Words')]),
    bookmark('https://example.com/d', []),
  ), []);
  expect(file.pages.map((p) => [p.url.at(-1), p.inbox])).toEqual([['a', true], ['b', true], ['c', undefined]]);
  expect(counts).toMatchObject({ pages: 3, inbox: 2 });
});

it('takes only stored files from the CSV, undated and in order', () => {
  const csv = HEADER
    + csvRow('https://example.com/a', 'Highlight:In the API\n')
    + csvRow(PDF, 'Highlight:Has "quotes", a comma\r\nand a line\nSticky notes:A note\nSee Highlight: here\nHighlight:Second\n')
    + csvRow(`${PDF}-2`, '')
    + csvRow(`${PDF}-3`, 'Highlight:The API has this one\n');
  const { file, counts } = convert(api(bookmark(`${PDF}-3`, [])), readCsv(csv));
  expect(file.pages).toEqual([{
    url: PDF, title: 'A "file", stored', description: '', tags: ['one', 'two words'], saved: '2019-05-06T07:08:09.000Z',
    annotations: [
      { id: expect.any(String), quote: 'Has "quotes", a comma\r\nand a line', note: 'A note\nSee Highlight: here', created: null, edited: null, original: { place: 1 } },
      { id: expect.any(String), quote: 'Second', note: '', created: null, edited: null, original: { place: 2 } },
    ],
  }]);
  expect(counts).toMatchObject({ storedFiles: 2, highlights: 2, undated: 2 });
});

it('stops at anything unexpected, and names the place without quoting the data', () => {
  const problem = (run: () => unknown) => {
    try {
      run();
    } catch (error) {
      return error instanceof Error ? error.message : '';
    }
    return 'no error';
  };
  const ok = bookmark('https://example.com/a', []);
  expect(problem(() => readApi('[{"url": Private', '000100.json'))).toBe('000100.json is not complete JSON.');
  expect(problem(() => readApi('{}', '000100.json'))).toBe('000100.json is not a list of records.');
  expect(problem(() => api(ok, bookmark('https://example.com/b', [highlight('Fine'), { content: 5 }])))).toBe('000000.json, bookmark 2, highlight 2: content is not text.');
  expect(problem(() => api(bookmark('https://example.com/b', [highlight('Private', [], 'Private')])))).toBe('000000.json, bookmark 1, highlight 1: the date is not in the expected form.');
  expect(problem(() => api({ ...ok, shared: 'Private' }))).toBe('000000.json, bookmark 1: shared is neither yes nor no.');
  expect(problem(() => api({ ...ok, readlater: undefined }))).toBe('000000.json, bookmark 1: readlater is neither yes nor no.');
  expect(problem(() => readCsv(`${HEADER}Private,row\n`))).toBe('CSV record 1 has 2 values instead of 7.');
  expect(problem(() => readCsv(`${HEADER}"Private`))).toBe('The CSV cannot be read after record 1.');
  for (const lost of ['Private', 'Sticky notes:Private']) expect(problem(() => readCsv(HEADER + csvRow(PDF, lost)))).toBe('CSV record 1: text that belongs to no highlight.');
});

it('converts a folder, and needs exactly one CSV', () => {
  const answers = path.join(folder, 'diigo-api/bookmarks');
  fs.mkdirSync(answers, { recursive: true });
  fs.writeFileSync(path.join(answers, '000000.json'), JSON.stringify([bookmark('https://example.com/a', [highlight('caf\u00e9')])]));
  expect(() => convertFolder(folder)).toThrow('exactly one CSV');
  fs.writeFileSync(path.join(folder, '1_csv_2.csv'), HEADER + csvRow(PDF, 'Highlight:Stored\n'));
  expect(convertFolder(folder)).toMatchObject({ pages: 2, written: 2 });
  const saved = JSON.parse(fs.readFileSync(path.join(folder, 'diigo-import.json'), 'utf8')) as ReturnType<typeof convert>['file'];
  expect(saved.pages.map((p) => p.annotations[0]?.quote)).toEqual(['caf\u00e9', 'Stored']);
  expect(fs.readdirSync(folder)).not.toContain('diigo-import.json.part');
  fs.writeFileSync(path.join(folder, '3_csv_4.csv'), HEADER);
  expect(() => convertFolder(folder)).toThrow('exactly one CSV');
});
