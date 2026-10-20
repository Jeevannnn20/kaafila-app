import {expect,it} from 'vitest';
import {tripWindowError} from '../../src/lib/shared/trip-window';
it('explains reversed or same-day windows, rather than blaming an unspecified save error',()=>{
 expect(tripWindowError('2026-12-04','2026-12-01',3)).toContain('end must be after');expect(tripWindowError('2026-12-04','2026-12-04',1)).toContain('end must be after');
});
it('explains a trip longer than its window and accepts the exact checkout boundary',()=>{
 expect(tripWindowError('2026-12-04','2026-12-06',3)).toBe('Your window allows 2 nights, but the trip is 3 nights. Extend the window or shorten the trip.');expect(tripWindowError('2026-12-04','2026-12-07',3)).toBeUndefined();
});
it('handles invalid dates and invalid lengths without throwing',()=>{
 expect(tripWindowError('2026-02-30','2026-03-04',2)).toContain('valid window');for(const n of [0,1.5,32768,NaN])expect(tripWindowError('2026-12-01','2026-12-20',n)).toContain('whole-number');
});
