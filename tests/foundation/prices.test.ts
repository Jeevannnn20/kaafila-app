import {expect,it} from 'vitest';
import {priceLabel} from '../../src/lib/shared/prices';
it('uses the oldest contributing checked date and lists all distinct sources',()=>{
 expect(priceLabel([{source:'sample',checked_on:'2026-10-21'},{source:'curated',checked_on:'2026-10-18'},{source:'curated',checked_on:'2026-10-20'}])).toBe('indicative · checked 2026-10-18 · curated / sample');
});
it('preserves the source and checked date for an individual price',()=>{
 for(const source of ['curated','sample','mindcase','places'])expect(priceLabel([{source,checked_on:'2026-10-10'}])).toBe(`indicative · checked 2026-10-10 · ${source}`);
});
