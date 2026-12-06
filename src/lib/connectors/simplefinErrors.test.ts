import { describe, expect, it } from 'vitest';
import { feedErrorTexts } from './simplefin';

describe('feedErrorTexts', () => {
  it('reads the plain errors list', () => {
    expect(feedErrorTexts({ errors: ['Connection to Example Bank may need attention'] })).toEqual([
      'Connection to Example Bank may need attention',
    ]);
  });

  // The bridge's guide says responses carry structured errors in "errlist"
  // and that apps must show them; until 2026-12 the connector never read it.
  it('reads the structured errlist too, by its message, else its code', () => {
    expect(
      feedErrorTexts({
        errlist: [
          { code: 'con.auth', msg: 'Example Bank needs you to sign in again', conn_id: 'CON-0001' },
          { code: 'gen.rate' },
          { message: 'A third wording' },
          'a bare string',
          null,
          42,
          { code: '' },
        ],
      }),
    ).toEqual([
      'Example Bank needs you to sign in again',
      'SimpleFIN reported gen.rate',
      'A third wording',
      'a bare string',
    ]);
  });

  it('says a warning once when both fields carry it', () => {
    expect(feedErrorTexts({ errors: ['Same text'], errlist: [{ msg: 'Same text' }] })).toEqual(['Same text']);
  });

  it('is empty for a clean response or a malformed errlist', () => {
    expect(feedErrorTexts({})).toEqual([]);
    expect(feedErrorTexts({ errors: [], errlist: 'not a list' as unknown as unknown[] })).toEqual([]);
  });
});
