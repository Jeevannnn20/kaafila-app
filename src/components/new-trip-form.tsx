'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { createTripAction } from '@/app/actions';
import { track } from '@/lib/client/analytics';
export function NewTripForm({ destinations }: { destinations: string[] }) {
  const [friends, setFriends] = useState([{ id: 0, name: 'Me' }, { id: 1, name: '' }, { id: 2, name: '' }]);
  const [nextID, setNextID] = useState(3); const [destination, setDestination] = useState(destinations.includes('Goa') ? 'Goa' : destinations[0] || 'Other');
  const [mode, setMode] = useState('fixed');
  const [error, setError] = useState(''); const [pending, startTransition] = useTransition(); const router = useRouter();
  function submit(form: FormData) { setError(''); startTransition(async () => { const result = await createTripAction(form); if (result.error) setError(result.error); else if (result.url) { track('trip_created'); router.push(result.url); } }); }
  return <form onSubmit={event => { event.preventDefault(); submit(new FormData(event.currentTarget)); }} className="stack"><div className="field"><label htmlFor="trip-name">Trip name</label><input id="trip-name" name="name" placeholder="The trip we keep talking about" required autoComplete="off"/></div>
    <div className="field"><label htmlFor="origin-city">Origin city</label><input id="origin-city" name="origin_city" required autoComplete="address-level2"/></div>
    <div className="field"><label htmlFor="destination-mode">Destination mode</label><select id="destination-mode" name="destination_mode" value={mode} onChange={e => setMode(e.target.value)}><option value="fixed">One fixed destination</option><option value="shortlist">A shortlist</option><option value="open">Open to ideas</option></select></div>
    {mode === 'shortlist' && <div className="field"><label htmlFor="shortlist">Destination shortlist</label><input id="shortlist" name="destination_shortlist" required placeholder="Goa, Da Nang"/><p className="helper">Separate destinations with commas.</p></div>}
    {mode === 'fixed' && <><div className="field"><label htmlFor="destination">Destination</label><select id="destination" name="destination" value={destination} onChange={e => setDestination(e.target.value)}>{destinations.map(name=><option key={name} value={name}>{name}</option>)}<option value="Other">Other</option></select></div>
    {destination === 'Other' && <div className="field"><label htmlFor="other-destination">Where are you thinking?</label><input id="other-destination" name="otherDestination" required/></div>}
    </>}
    <fieldset><legend>Trip window</legend><div className="date-grid"><div className="field"><label htmlFor="window-start">Window starts</label><input id="window-start" name="date_window_start" type="date" required/></div><div className="field"><label htmlFor="window-end">Window ends</label><input id="window-end" name="date_window_end" type="date" required/></div></div></fieldset>
    <div className="field"><label htmlFor="trip-nights">Trip length (nights)</label><input id="trip-nights" name="trip_length_nights" type="number" min="1" max="32767" required inputMode="numeric"/></div>
    <fieldset><legend>Your people</legend><p className="helper">At least three, including you. Use a different name for each person.</p><div className="friends">{friends.map((friend, index) => <div className="friend-row" key={friend.id}><div className="field"><label htmlFor={`friend-${friend.id}`}>{index === 0 ? 'Your name' : `Friend ${index}`}</label><input id={`friend-${friend.id}`} name="memberName" required value={friend.name} onChange={e => setFriends(friends.map(f => f.id === friend.id ? { ...f, name: e.target.value } : f))} autoComplete="off"/></div><button type="button" className="remove-button" aria-label={`Remove ${friend.name || `friend ${index}`}`} disabled={friends.length <= 3} onClick={() => setFriends(friends.filter(f => f.id !== friend.id))}>×</button></div>)}</div><button type="button" className="button outline" onClick={() => { setFriends([...friends, { id: nextID, name: '' }]); setNextID(nextID + 1); }}>+ Add a friend</button></fieldset>
    <p className="form-message" aria-live="polite" role="status">{error || (pending ? 'Making room for everyone…' : '')}</p><button className="button" disabled={pending} type="submit">{pending ? 'Creating…' : 'Create trip'} <span aria-hidden="true">↗</span></button>
  </form>;
}
