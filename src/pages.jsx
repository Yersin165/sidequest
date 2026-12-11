import React from 'react';
import { ArrowRight, ArrowUpRight, CalendarDays, Check, Compass, MapPin, MessageCircle, Mountain, Pencil, Plus, Route, ThumbsDown, ThumbsUp, Trash2, Users, Wallet } from 'lucide-react';
import { tripPhotos } from './tripPhotos.js';

function Faces({people=[]}){if(!people.length)return <div className="faces"><span className="face face-0"><Users size={12}/></span></div>;return <div className="faces">{people.slice(0,4).map((person,i)=><span className={`face face-${i}`} key={person.id||person.name} title={person.name}>{person.name.slice(0,1).toUpperCase()}</span>)}</div>}
function Scenic({className='',cover,photoUrl}){const photo=tripPhotos.find(item=>item.id===cover);const src=photoUrl||photo?.url;return <div className={`scenic ${src?'has-photo':''} ${className}`} role="img" aria-label={photoUrl?'Custom trip photo':photo?.name||'Almaty and the mountains'}>{src&&<img className="scenic-photo" src={src} alt="" referrerPolicy="no-referrer"/>}<div className="skyline"/><div className="mountains"/><div className="city-lights"/></div>}
function PageTitle({eyebrow,title,description,action}){return <div className="subpage-title"><div><small>{eyebrow}</small><h1>{title}</h1><p>{description}</p></div>{action}</div>}

export function LandingPage({onStart,onTrips,onHow,onAccess}){
 return <div className="landing-page">
  <section className="landing-hero"><div className="hero-copy"><span className="hero-badge"><Users size={13}/> Your people. Your city. Your sidequest.</span><h1>Turn group chat chaos into a clear daily plan.</h1><p>Build a timeline together. Vote. See travel time. Split costs.</p><div className="hero-actions"><button className="button primary" onClick={onStart}>Start a trip <ArrowRight size={16}/></button><button className="button secondary" onClick={onHow}>▷ &nbsp; How it works</button></div><div className="social-proof"><Faces/><span>For the “we should go somewhere” group chat.</span></div></div>
   <button className="hero-preview" onClick={onTrips} aria-label="Open a sample trip"><Scenic className="hero-cover"/><div className="preview-body"><div className="preview-top"><div><b>Example trip</b><small>Your destination · your dates · your group</small></div><span className="online-tag">● Group plan</span></div><div className="preview-route">{[['09:00','Coffee stop','Start the morning together.'],['10:00','City park','Leave room to explore.'],['14:00','Scenic viewpoint','Finish with a good view.']].map((p,i)=><div className="preview-stop" key={p[1]}><small>{p[0]}</small><i className={`stop-photo p${i}`}/><span><b>{p[1]}</b><small>{p[2]}</small></span><span className="route-dot">{i+1}</span></div>)}</div></div></button>
  </section>
  <section className="feature-row"><article><small>01</small><div><MapPin/><b>Add places</b><p>Save the café, the view, the late dinner. All in one place.</p></div></article><article><small>02</small><div><ThumbsUp/><b>Vote together</b><p>Find the group’s yes. No more lost polls or endless replies.</p></div></article><article><small>03</small><div><Route/><b>Follow the plan</b><p>A clear route, realistic gaps, and costs split fairly.</p></div></article></section>
  <footer className="landing-footer"><span>Big weekends. Small planning energy.</span><button onClick={onAccess}>✦ &nbsp;Pricing options are coming soon.</button><span>© 2026 Sidequest</span></footer>
 </div>
}

export function TripsPage({trips=[],onStart,onOpen}){
 return <div className="subpage trips-page"><PageTitle eyebrow="YOUR PEOPLE, YOUR PLANS" title="Your next good story." description="Pick up a plan or start somewhere new." action={<button className="button primary" onClick={onStart}><Plus size={18}/> Start a trip</button>}/><div className="section-label"><h2>My trips</h2><span>{trips.length} saved</span></div>{trips.length?<div className="trip-cards">{trips.map(trip=><button className="trip-card" key={trip.id} onClick={()=>onOpen(trip)}><Scenic cover={trip.cover} photoUrl={trip.photo_url}/><div className="trip-card-body"><div><h3>{trip.name}</h3><ArrowUpRight size={18}/></div><p>{trip.destination} · {trip.start_date}</p><div className="trip-meta"><Faces people={trip.people}/><span className="status-pill">{trip.places?.length||0} places · {trip.people?.length||1} members</span></div></div></button>)}</div>:<section className="empty-trips"><Compass size={34}/><h2>No trips yet</h2><p>Create a trip for your group, or join one with an invite code.</p><div><button className="button primary" onClick={()=>onStart('create')}><Plus size={18}/> Create your first trip</button><button className="button secondary" onClick={()=>onStart('join')}>Join with a code</button></div></section>}<button className="join-trip" onClick={()=>onStart('join')}>Have an invite code? Join a trip <ArrowRight size={18}/></button></div>
}

function tripDayDate(trip,day){
 const [year,month,date]=String(trip?.start_date||'').split('-').map(Number);
 if(!year||!month||!date)return '';
 return new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric'}).format(new Date(year,month-1,date+day-1));
}
export function PlanPage({trip,day=1,onDayChange,onAddDay,onAddPlace,onVote,onPlaceDetail,onEditPlace,onDeletePlace,onEditRoute,onEditTrip,onChangePhoto,onDeleteTrip,isOrganizer=false,places=[]}){
 const visiblePlaces=places.filter(p=>p.day===day);const dateLabel=tripDayDate(trip,day);const routeMap=new Map((trip?.routes||[]).map(route=>[`${route.from_place_id}:${route.to_place_id}`,route]));
 return <div className="subpage plan-page">
  <PageTitle eyebrow={`${trip?.destination||'YOUR TRIP'} / ${trip?.start_date||''}`} title={trip?.name||'Trip plan'} description={`${trip?.people?.length||1} members · ${trip?.days||1} planned days`} action={<><button className="button secondary" onClick={()=>navigator.clipboard?.writeText(`${location.origin}/?invite=${trip?.invite_code||''}`)}>Copy invite link</button>{isOrganizer&&<><button className="button secondary" onClick={onEditTrip}><Pencil size={16}/> Edit trip</button><button className="button danger" onClick={onDeleteTrip}><Trash2 size={16}/> Delete trip</button></>}<button className="button primary" onClick={onAddPlace}><Plus size={18}/> Add place</button></>}/>
  <div className="trip-cover-banner"><Scenic className="plan-cover" cover={trip?.cover} photoUrl={trip?.photo_url}/><span>{trip?.photo_url?'Custom photo':tripPhotos.find(item=>item.id===trip?.cover)?.name||'Trip photo'}</span>{isOrganizer&&<button className="button secondary" onClick={onChangePhoto}>Choose trip photo</button>}</div>
  <div className="plan-days" role="tablist" aria-label="Choose a trip day">{Array.from({length:Math.max(1,Number(trip?.days)||1)},(_,i)=>i+1).map(itemDay=><button role="tab" aria-selected={day===itemDay} className={day===itemDay?'active':''} key={itemDay} onClick={()=>onDayChange(itemDay)}><b>Day {itemDay}</b><span>{tripDayDate(trip,itemDay)}</span></button>)}<button className="add-day-button" onClick={onAddDay}><Plus size={17}/> Add a day</button></div>
  <div className="plan-layout">
   <section className="timeline-panel"><div className="section-label"><div><h2>Day {day} itinerary</h2><span>{dateLabel?`${dateLabel} · `:''}{visiblePlaces.length} scheduled stop{visiblePlaces.length===1?'':'s'} · sorted by time</span></div><button className="day-pill">Day {day}</button></div>
    {visiblePlaces.length ? visiblePlaces.map((place,i)=><div className="place-timeline-item" key={place.id}>
     <article className="stop-card"><time className="stop-time">{place.time}<i/></time><Scenic className={`stop-cover stop-${i%4}`} photoUrl={place.photo_url}/><div className="stop-info"><div><h3>{place.name}</h3><span>{place.category} · Added by {place.added_by_name||'a member'}</span><small>{place.note||'Added to the group itinerary.'}</small><small className="place-estimate">{Number(place.cost||0).toLocaleString()} ₸ estimated group cost</small></div><div className="stop-buttons"><button onClick={()=>onVote(place)} aria-label="Vote"><ThumbsUp size={17}/> {place.yes_count||0}</button><button onClick={()=>onPlaceDetail(place)} aria-label="View place"><MessageCircle size={17}/> Details</button>{isOrganizer&&<><button onClick={()=>onEditPlace(place)} aria-label={`Edit ${place.name}`}><Pencil size={16}/></button><button onClick={()=>onDeletePlace(place)} aria-label={`Delete ${place.name}`}><Trash2 size={16}/></button></>}</div></div></article>
     {i<visiblePlaces.length-1&&(()=>{const next=visiblePlaces[i+1];const route=routeMap.get(`${place.id}:${next.id}`);return <div className="transit"><span>┆</span><div className="transit-route"><b>{route?`${route.travel_minutes} min travel`:'Route not planned'}</b><small>{place.name} → {next.name}{route?.distance_meters?` · ${(route.distance_meters/1000).toFixed(1)} km`:''}{route?.estimated_minutes?` · map estimate ${route.estimated_minutes} min`:''}</small>{route?.route_url&&<a href={route.route_url} target="_blank" rel="noreferrer">Open navigation <ArrowUpRight size={13}/></a>}</div>{isOrganizer&&<button className="transit-edit" onClick={()=>onEditRoute(place,next)}>{route?'Edit route':'Create route'}</button>}</div>})()}
    </div>) : <div className="empty">No places added yet. Add the first idea for your group.</div>}
    <button className="add-stop" onClick={onAddPlace}><Plus size={18}/> Schedule another place on Day {day}</button>
   </section>
   <aside className="trip-share-panel"><div className="share-panel-heading"><Users size={21}/><div><h2>Your group</h2><p>{trip?.people?.length||1} trip members</p></div></div><div className="member-list">{(trip?.people||[]).map(person=><div className="member-row" key={person.id}><span className="member-avatar">{person.name.slice(0,1).toUpperCase()}</span><span>{person.name}</span><small>{person.role==='owner'?'Organizer':'Member'}</small></div>)}</div><div className="invite-box"><small>INVITE CODE</small><strong>{trip?.invite_code||'—'}</strong><span>Send this code or the invite link. Friends sign in or create an account, then they are added to this trip.</span><button className="button secondary" onClick={()=>navigator.clipboard?.writeText(trip?.invite_code||'')}>Copy code</button></div></aside>
  </div>
 </div>
}

function voteDayDate(trip,day){
 const [year,month,date]=String(trip?.start_date||'').split('-').map(Number);
 if(!year||!month||!date)return '';
 return new Intl.DateTimeFormat(undefined,{weekday:'short',month:'short',day:'numeric'}).format(new Date(year,month-1,date+day-1));
}

export function VotePage({trip,initialDay=1,initialPlaceId=null,accountId,places=[],onVote,onDiscuss,onDeleteComment}){
 const dayCount=Math.max(1,Number(trip?.days)||1);
 const [selectedDay,setSelectedDay]=React.useState(initialDay);
 const dayPlaces=places.filter(place=>place.day===selectedDay);
 const initialPlaceIndex=dayPlaces.findIndex(place=>place.id===initialPlaceId);
 const [selected,setSelected]=React.useState(()=>initialPlaceIndex<0?0:initialPlaceIndex);
 React.useEffect(()=>{if(selectedDay>dayCount)setSelectedDay(dayCount)},[dayCount,selectedDay]);
 const place=dayPlaces[selected];
 const votedCount=dayPlaces.filter(item=>item.my_vote).length;const dateLabel=voteDayDate(trip,selectedDay);
 const [message,setMessage]=React.useState('');
 const discussion=(trip?.comments||[]).filter(comment=>comment.place_id===place?.id);
 const tripWideDiscussion=(trip?.comments||[]).filter(comment=>!comment.place_id);
 React.useEffect(()=>setMessage(''),[place?.id]);
 async function postComment(event){event.preventDefault();const text=message.trim();if(!text||!place)return;const saved=await onDiscuss(place,text);if(saved)setMessage('')}
 function renderComment(comment){return <article className="discussion-comment" key={comment.id}><span className="discussion-avatar">{comment.person.slice(0,1).toUpperCase()}</span><div><b>{comment.person}</b><p>{comment.message}</p></div><div className="discussion-comment-actions"><time>{new Date(Number(comment.created_at)*1000).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time>{comment.author_id===accountId&&<button className="comment-delete" onClick={()=>onDeleteComment(comment)} aria-label={`Delete your comment by ${comment.person}`}><Trash2 size={15}/><span>Delete</span></button>}</div></article>}
 return <div className="subpage vote-page">
  <PageTitle eyebrow={`${trip?.name||'YOUR TRIP'} · GROUP VOTE`} title="Vote on the plan" description={`Day ${selectedDay}${dateLabel?` · ${dateLabel}`:''}: ${votedCount} of ${dayPlaces.length} places voted by you`} action={<div className="vote-progress"><i style={{width:`${dayPlaces.length?Math.round(votedCount/dayPlaces.length*100):0}%`}}/></div>}/>
  <div className="vote-days" role="tablist" aria-label="Choose a trip day">{Array.from({length:dayCount},(_,i)=>i+1).map(day=><button role="tab" aria-selected={selectedDay===day} className={selectedDay===day?'active':''} key={day} onClick={()=>{setSelectedDay(day);setSelected(0)}}>Day {day}<span>{voteDayDate(trip,day)} · {places.filter(p=>p.day===day).length} places</span></button>)}</div>
  <div className="vote-board"><div className="vote-main">
   {place?<>
    <article className="vote-place"><Scenic/><div className="vote-place-body"><div><h2>{place.name}</h2><span className={`status-pill ${place.my_vote?'my-vote-status':''}`}>{place.my_vote?`Your vote: ${place.my_vote==='yes'?'I’m in':'Not for me'}`:`${place.yes_count||0} yes · ${place.no_count||0} no`}</span></div><p>{dateLabel?`${dateLabel} · `:''}{place.time} · {place.category} · {Number(place.cost||0).toLocaleString()} ₸ estimated group cost</p><small>{place.note||'Added to the day plan.'}</small></div></article>
    <div className="vote-actions"><button aria-pressed={place.my_vote==='no'} className={place.my_vote==='no'?'vote-selected vote-no':''} onClick={()=>onVote(place,'no')}><ThumbsDown/><span>{place.my_vote==='no'?'Your vote: no':'Not for me'}</span></button><button onClick={()=>{document.getElementById('place-discussion')?.scrollIntoView({behavior:'smooth',block:'center'});document.querySelector('#place-discussion textarea')?.focus({preventScroll:true})}}><MessageCircle/><span>Discuss place</span></button><button aria-pressed={place.my_vote==='yes'} className={place.my_vote==='yes'?'vote-selected vote-yes':''} onClick={()=>onVote(place,'yes')}><ThumbsUp/><span>{place.my_vote==='yes'?'Your vote: yes':'I’m in'}</span></button></div>
    <section className="vote-discussion" id="place-discussion" aria-labelledby="discussion-title">
     <div className="discussion-heading"><div><span>PLACE DISCUSSION</span><h2 id="discussion-title">Talk about {place.name}</h2><p>{dateLabel?`${dateLabel} · `:''}{place.time} · Visible to trip members</p></div><MessageCircle size={23}/></div>
     <div className="discussion-thread">{discussion.length?discussion.map(renderComment):<p className="discussion-empty">No comments yet. Ask about this place or share what the group should consider.</p>}</div>
     {!!tripWideDiscussion.length&&<div className="trip-wide-discussion"><h3>Comments about the whole trip</h3><p>These earlier messages weren’t attached to a specific place.</p>{tripWideDiscussion.map(renderComment)}</div>}
     <form className="discussion-form" onSubmit={postComment}><textarea aria-label={`Message about ${place.name}`} value={message} onChange={event=>setMessage(event.target.value)} maxLength="1000" placeholder="Write a message about this place…"/><button className="button primary" disabled={!message.trim()}><MessageCircle size={17}/> Post comment</button></form>
    </section>
   </>:<div className="vote-empty"><Users size={30}/><h2>No places for Day {selectedDay} yet</h2><p>Add places to this day’s itinerary, then your group can vote on them here.</p></div>}
  </div><aside className="vote-list">{dayPlaces.map((item,i)=><button className={`${selected===i?'selected':''} ${item.my_vote?'has-my-vote':''}`} key={item.id} onClick={()=>setSelected(i)}><span className={item.yes_count>=item.no_count?'approved':''}>{item.my_vote==='yes'?<Check size={16}/>:i+1}</span><b>{item.time} · {item.name}</b><small>{`${item.my_vote?`Your vote: ${item.my_vote==='yes'?'I’m in':'Not for me'} · `:''}${item.yes_count||0} yes · ${item.no_count||0} no`}</small></button>)}</aside></div>
 </div>
}
