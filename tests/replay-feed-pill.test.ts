import { describe, expect, it } from 'vitest';
import { describeReplayFeed } from '../src/lib/replay-feed-pill';

const okru = 'https://ok.ru/videoembed/1?nochat=1';
const racinglap = 'https://weellz.live/replay?id=one';

describe('replay feed pill', () => {
  it('splits an ok.ru caption into the provider tag, the feed and its quality', () => {
    expect(describeReplayFeed('F1TV 1080p', okru)).toEqual({ provider: 'OK.ru', title: 'F1 TV', sub: '1080p', name: 'OK.ru · F1 TV · 1080p' });
    expect(describeReplayFeed('SkySports', okru)).toEqual({ provider: 'OK.ru', title: 'Sky Sports', sub: '', name: 'OK.ru · Sky Sports' });
  });
  it('leaves nothing but the tag when the caption names no broadcaster', () => {
    expect(describeReplayFeed('OK.ru', okru)).toEqual({ provider: 'OK.ru', title: '', sub: '', name: 'OK.ru' });
    expect(describeReplayFeed('OK.ru 720p', okru)).toEqual({ provider: 'OK.ru', title: '', sub: '720p', name: 'OK.ru · 720p' });
  });
  it('takes the provider out of a RacingLap label and marks it as the backup on request', () => {
    expect(describeReplayFeed('RacingLap · International Feed', racinglap)).toEqual({ provider: 'RacingLap', title: 'International Feed', sub: '', name: 'RacingLap · International Feed' });
    expect(describeReplayFeed('RacingLap · F1 TV', racinglap, { backup: true })).toEqual({ provider: 'RacingLap', title: 'F1 TV', sub: 'Backup', name: 'RacingLap · F1 TV · Backup' });
  });
  it('never invents a title and survives a label or address that will not parse', () => {
    expect(describeReplayFeed('', 'not a url', { fallback: 'Feed 2' })).toEqual({ provider: '', title: 'Feed 2', sub: '', name: 'Feed 2' });
    expect(describeReplayFeed('  Weellz  ·  International   feed ', racinglap).title).toBe('International Feed');
  });
});
