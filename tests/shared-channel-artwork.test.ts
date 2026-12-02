import { describe, expect, it } from 'vitest';
import { shareBintvChannelArtwork } from '../src/lib/shared-channel-artwork';
import type { OtherStreamItem } from '../src/lib/other-streams';

function item(title: string, provider: OtherStreamItem['provider'], artwork?: string, alwaysLive = true): OtherStreamItem {
  return {key:provider+title,provider,id:'id',title,category:'Sports',subtitle:'',tag:'',viewers:0,alwaysLive,embedUrl:'https://example.com',fallbackUrl:'https://example.com',color:'#123',artwork};
}
describe('shared BinTV channel posters', () => {
  it('uses matching BinTV artwork across providers without changing the source', () => {
    const channels = [item('MotoGP Channel','zlive','https://zlive.example/poster.jpg'), item('  MotoGP   Channel · TimStreams','bintv','https://bintv.example/motogp.jpg')];
    const result = shareBintvChannelArtwork(channels);
    expect(result[0].artwork).toBe('https://bintv.example/motogp.jpg');
    expect(result[0].artworkFallback).toBe('https://zlive.example/poster.jpg');
    expect(result[0].provider).toBe('zlive'); expect(result[0].embedUrl).toBe(channels[0].embedUrl);
    expect(channels[0].artwork).toBe('https://zlive.example/poster.jpg');
  });
  it('does not match distinct names or replace event artwork', () => {
    const result = shareBintvChannelArtwork([item('Sky Sports 1','bintv','https://example.com/1.jpg'),item('Sky Sports 2','zlive'),item('Sky Sports 1','ppv',undefined,false)]);
    expect(result[1].artwork).toBeUndefined(); expect(result[2].artwork).toBeUndefined();
  });
  it('avoids ambiguous same-name posters', () => {
    const result = shareBintvChannelArtwork([item('Channel','bintv','https://example.com/1.jpg'),item('Channel','bintv','https://example.com/2.jpg'),item('Channel','zlive')]);
    expect(result[2].artwork).toBeUndefined();
  });
});
