import { dateDay } from './preferences';
export function tripWindowError(start:string,end:string,nights:number):string|undefined {
 if(!Number.isInteger(nights)||nights<1||nights>32767)return 'Enter a whole-number trip length between 1 and 32,767 nights.';
 let days:number;
 try{days=dateDay(end)-dateDay(start);}catch{return 'Choose valid window start and end dates.';}
 if(days<=0)return 'The window end must be after the window start.';
 if(nights>days)return `Your window allows ${days} ${days===1?'night':'nights'}, but the trip is ${nights} nights. Extend the window or shorten the trip.`;
}
