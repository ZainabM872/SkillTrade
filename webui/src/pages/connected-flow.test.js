import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import Teach from "./teach";
import Booking from "./booking";
import Sessions from "./sessions";
import Notifications from "./notifications";
import MeetingLocation from "./meeting-location";
import LocationShared from "./location-shared";
import Arrived from "./arrived";
import SessionStarted from "./session-started";
import RateSession from "./rate-session";
import SessionDetails from "./session_detail";
import TeachingLocations from "./teaching-locations";
import ReviewListing from "./review_listing";
import Availability from "./availability";

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
});
afterAll(() => {
  delete HTMLDialogElement.prototype.showModal;
  delete HTMLDialogElement.prototype.close;
});
const originalFetch = global.fetch;
beforeEach(() => {
  localStorage.clear();
  global.fetch = jest.fn(async url => ({ ok: true, json: async () => url === "/api/rating-sessions" ? { sessions: [] } : [{ ...listing, listing_id: 7 }] }));
});
afterEach(() => { global.fetch = originalFetch; });
function flow(entry) {
  return render(<MemoryRouter initialEntries={[entry]}><Routes>
    <Route path="/teach" element={<Teach />} />
    <Route path="/explore" element={<h1>Explore skills</h1>} />
    <Route path="/booking" element={<Booking />} />
    <Route path="/meeting-location" element={<MeetingLocation />} />
    <Route path="/location-shared" element={<LocationShared />} />
    <Route path="/arrived" element={<Arrived />} />
    <Route path="/session-started" element={<SessionStarted />} />
    <Route path="/rate-session" element={<RateSession />} />
    <Route path="/sessions/:id" element={<SessionDetails />} />
    <Route path="/sessions" element={<Sessions />} />
    <Route path="/teach/availability" element={<Availability />} />
    <Route path="/teach/meeting-details" element={<TeachingLocations />} />
    <Route path="/teach/review-listing" element={<ReviewListing />} />
    <Route path="/notifications" element={<Notifications />} />
  </Routes></MemoryRouter>);
}
const listing = {
  listing_id: "preview-ceramics", title: "Ceramics", teacher_name: "Casey Lee",
  duration_minutes: 90, point_cost: 25, session_mode: "in-person",
  meetingLocations: [{ name: "Studio entrance", note: "Meet by the blue door." }],
};

const savedSession = {session_id:'42',listing_id:'7',title:'Ceramics',teacher_name:'Casey Lee',learner_name:'Sam',teacher_id:'1',learner_id:'2',your_role:'learning',status:'confirmed',mode:'in_person',location_name:'Studio entrance',instructions:'Meet by the blue door.',start_time:'2030-12-01T20:00:00Z',end_time:'2030-12-01T21:30:00Z',point_cost:'22.5',category:'Art'};
function realBooking({mode='online',error=false,community=false,noSlots=false}={}) {
 global.fetch = jest.fn(async (url, options={}) => {
  let data;
  if(url==='/api/listings') data=[{...listing,listing_id:7,point_cost:22.5,session_mode:mode,is_community:community}];
  else if(url.includes('/booking-options')) data={listing:{...listing,session_mode:mode,is_community:community},availablePoints:0,learningCost:community?0:undefined,timezone:'America/Edmonton',slots:noSlots?[]:[{start_time:'2030-12-01T20:00:00Z'}],locations:[{location_id:'9',location_name:'Studio entrance'}]};
  else if(url==='/api/sessions' && options.method==='POST') return {ok:!error,json:async()=>error?{error:'This time is no longer available.'}:{session_id:'42'}};
  else if(url==='/api/sessions/42/attendance') data={session:{...savedSession,your_role:'learner',arrival_open:true,ended:false},own:null,partner:null};
  else if(url==='/api/sessions/42') data={session:{...savedSession,booking_kind:community?'community':'legacy'}};
  else data={};
  return {ok:true,json:async()=>data};
 });
}
test('cancelled sessions leave Upcoming and remain available in Past history',async()=>{
 const cancelled={session_id:'42',listing_id:'7',title:'Cancelled ceramics',teacher_id:'1',learner_id:'2',teacher_name:'Casey Lee',learner_name:'Sam',your_role:'learning',status:'cancelled',mode:'online',start_time:'2030-12-01T20:00:00Z',end_time:'2030-12-01T21:30:00Z',point_cost:'22.5',category:'Art'};
 global.fetch=jest.fn(async url=>{
  if(url==='/api/sessions') return {ok:true,json:async()=>({sessions:[cancelled]})};
  if(url==='/api/auth/me') return {ok:true,json:async()=>({user:{name:'Sam',email:'sam@example.com',points:0,userId:'2'}})};
  return {ok:true,json:async()=>({})};
 });
 flow('/sessions');
 expect(await screen.findByText('No upcoming sessions yet. Explore skills to book your first one.')).toBeInTheDocument();
 userEvent.click(screen.getByRole('button',{name:'Past'}));
 expect(await screen.findByRole('heading',{name:'Cancelled ceramics'})).toBeInTheDocument();
});
test('cancellation notifications link to the affected session',async()=>{
 global.fetch=jest.fn(async url=>{
  if(url==='/api/notifications') return {ok:true,json:async()=>({notifications:[{notification_id:'8',session_id:'42',type:'session_cancelled',message:'Sam cancelled your Ceramics session.'}]})};
  if(url==='/api/auth/me') return {ok:true,json:async()=>({user:{name:'Casey Lee',email:'casey@example.com',points:0,userId:'1'}})};
  return {ok:true,json:async()=>({})};
 });
 flow('/notifications');
 expect(await screen.findByText('Sam cancelled your Ceramics session.')).toBeInTheDocument();
 expect(screen.getByRole('link',{name:'View session'})).toHaveAttribute('href','/sessions/42');
});
test('booking saves the selected real slot and opens its database session', async () => {
  realBooking();
  flow('/booking?listing=7');
  const timeGrid = screen.getByLabelText('Available session times');
  const slotButton = await waitFor(() => {
    const btns = timeGrid.querySelectorAll('button');
    expect(btns.length).toBeGreaterThan(0);
    return btns[0];
  });
  fireEvent.click(slotButton);
  fireEvent.click(screen.getByRole('button', { name: 'Request session' }));
  fireEvent.click(screen.getByRole('button', { name: 'Send request' }));

  await waitFor(() => {
    expect(global.fetch).toHaveBeenCalledWith(
      '/api/sessions',
      expect.objectContaining({ method: 'POST' })
    );
  });

  expect(await screen.findByRole('button', { name: /I[’']ve arrived/i })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Complete session & points' })).toHaveAttribute('href', '/session-started?sessionId=42');
});
test('in-person booking requires an approved place before sending',async()=>{
 realBooking({mode:'in_person'});flow('/booking?listing=7');
const timeGrid = screen.getByLabelText('Available session times');
const slotButton = await waitFor(() => {
  const btns = timeGrid.querySelectorAll('button');
  expect(btns.length).toBeGreaterThan(0);
  return btns[0];
});
userEvent.click(slotButton);
 expect(screen.getByRole('button',{name:'Request session'})).toBeDisabled();
 userEvent.selectOptions(screen.getByRole('combobox',{name:'Approved meeting place'}),'9');
 expect(screen.getByRole('button',{name:'Request session'})).toBeEnabled();
});
test('stale availability keeps the request open and displays the server error',async()=>{
 realBooking({error:true});flow('/booking?listing=7');
const timeGrid = screen.getByLabelText('Available session times');
const slotButton = await waitFor(() => {
  const btns = timeGrid.querySelectorAll('button');
  expect(btns.length).toBeGreaterThan(0);
  return btns[0];
});
userEvent.click(slotButton);
 userEvent.click(screen.getByRole('button',{name:'Request session'}));
 userEvent.click(screen.getByRole('button',{name:'Send request'}));
 expect(await screen.findByRole('alert')).toHaveTextContent('This time is no longer available.');
 expect(screen.getByRole('button',{name:'Send request'})).toBeEnabled();
});
test.each([/I[’']ve arrived/i, 'Share location'])('saved session keeps its correct meeting context for %s', async action => {
   realBooking();flow('/sessions/42');
 userEvent.click(await screen.findByRole('button',{name:action}));
 expect((await screen.findAllByText('Meet by the blue door.')).length).toBeGreaterThan(0);
});

test('teacher acceptance sends the meeting link and reloads the saved request',async()=>{
 const request={...savedSession,status:'requested',mode:'online',your_role:'teaching',can_accept:true};
 let accepted=false;
 global.fetch=jest.fn(async(url,options={})=>{
  if(url.endsWith('/accept')) {accepted=true;return {ok:true,json:async()=>({session_id:'42'})};}
  return {ok:true,json:async()=>({session:{...request,status:accepted?'confirmed':'requested',can_accept:!accepted}})};
 });
 flow('/sessions/42');
 fireEvent.change(await screen.findByRole('textbox',{name:'HTTPS meeting link'}),{target:{value:'https://example.com/lesson'}});
 userEvent.click(screen.getByRole('button',{name:'Accept session request'}));
 expect(await screen.findByRole('link',{name:'Complete session & points'})).toHaveAttribute('href','/session-started?sessionId=42');
 expect(fetch).toHaveBeenCalledWith('/api/sessions/42/accept',expect.objectContaining({method:'POST',body:JSON.stringify({meetingLink:'https://example.com/lesson'})}));
});

test("teaching locations saves and carries the skill and availability into listing review", async () => {
  flow({
    pathname: "/teach/meeting-details",
    state: {
      skill: { title: "Pottery", category: "art", difficulty: "beginner", description: "Make a bowl.", format: "in-person" },
      duration: 90,
      availability: { Tue: ["14:00"] },
    },
  });
  expect(screen.queryByRole("link", { name: /Continue to listing review/ })).not.toBeInTheDocument();
  userEvent.click(screen.getByRole("button", { name: "Add a location" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Location name" }), { target: { value: "Art studio" } });
  userEvent.click(screen.getByRole("button", { name: "Add location" }));
  userEvent.click(screen.getByRole("button", { name: "Continue" }));
  const potteryMatches = await screen.findAllByText("Pottery");
  expect(potteryMatches.length).toBeGreaterThanOrEqual(1);
  expect(screen.getByRole("heading", { name: "Pottery" })).toBeInTheDocument();
  expect(screen.getByText("Art studio")).toBeInTheDocument();
  expect(screen.getByText("Alex Test · In person in Calgary")).toBeInTheDocument();
  expect(screen.queryByText(/undefined/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Publish skill" })).toBeInTheDocument();
  expect(localStorage.getItem("skilltrade.listingDraft.v1")).toBeNull();
});


test("returning from Teaching locations restores the teammate's existing availability form", () => {
  flow({ pathname: "/teach/meeting-details", state: {
    skill: { title: "Pottery" }, duration: 90, availability: { Tue: ["14:00"] },
  } });
  userEvent.click(screen.getByRole("link", { name: "Back to availability" }));
  expect(screen.getByRole("button", { name: "90 minutes" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Tue" })).toHaveAttribute("aria-pressed", "true");
  expect(screen.getByRole("button", { name: "Remove 2:00 PM to 3:30 PM on Tue" })).toBeInTheDocument();
});

test('a teacher can choose a volunteer listing and carry that choice into availability',()=>{
 flow('/teach');
fireEvent.change(screen.getByLabelText(/Skill title/i), { target: { value: 'Free guitar introduction' } });
fireEvent.change(screen.getByLabelText(/Category/i), { target: { value: 'music' } });
fireEvent.change(screen.getByLabelText(/Description/i), { target: { value: 'A volunteer introduction.' } });
userEvent.click(screen.getByRole('checkbox', { name: /Offer a free community session/i }));
 userEvent.click(screen.getByRole('button',{name:'Online',exact:true}));
 userEvent.click(screen.getByRole('button',{name:'Continue to availability'}));
 expect(screen.getByText('Free community session · No points earned')).toBeInTheDocument();
});
test('publishing a volunteer draft sends the explicit community flag',async()=>{
 global.fetch=jest.fn(async()=>({ok:true,json:async()=>({listing_id:'99'})}));
 flow({pathname:'/teach/review-listing',state:{skill:{title:'Free guitar',category:'music',difficulty:'beginner',description:'Volunteer session.',format:'online',isCommunity:true},duration:60,availability:{Tue:[{start_time:'09:00',end_time:'10:00'}]},meetingLocations:[]}});
 expect(screen.getAllByText('Free community session').length).toBeGreaterThan(0);
 userEvent.click(screen.getByRole('button',{name:'Publish skill'}));
 await screen.findByRole('heading',{name:'Explore skills'});
 const sent=fetch.mock.calls.find(([url,options])=>url==='/api/listings' && options?.method==='POST');
 expect(JSON.parse(sent[1].body)).toMatchObject({is_community:true,point_cost:0,duration_minutes:60});
});
test('a zero-point learner can request a community session without a swap or reservation',async()=>{
 realBooking({community:true});flow('/booking?listing=7');
const timeGrid = screen.getByLabelText('Available session times');
const slotButton = await waitFor(() => {
  const btns = timeGrid.querySelectorAll('button');
  expect(btns.length).toBeGreaterThan(0);
  return btns[0];
});
userEvent.click(slotButton);
 expect(screen.getByRole('heading',{name:'Free community session'})).toBeInTheDocument();
 expect(screen.queryByRole('radio')).not.toBeInTheDocument();
 userEvent.click(screen.getByRole('button',{name:'Request session'}));
 expect(screen.getByText(/No points are reserved or spent/)).toBeInTheDocument();
 userEvent.click(screen.getByRole('button',{name:'Send request'}));
await screen.findByRole('button', { name: /I[’']ve arrived/i });
 const sent=fetch.mock.calls.find(([url,options])=>url==='/api/sessions' && options?.method==='POST');
 expect(JSON.parse(sent[1].body)).toMatchObject({bookingKind:'community',listingId:'7'});
});

test('an online community draft goes from availability straight to review without physical locations',()=>{
 flow({pathname:'/teach/availability',state:{skill:{title:'Volunteer guitar',category:'music',difficulty:'beginner',description:'A free lesson.',format:'online',isCommunity:true},duration:60,availability:{Tue:[{start_time:'09:00',end_time:'10:00'}]},meetingLocations:[]}});
 userEvent.click(screen.getByRole('button',{name:'Continue to listing review'}));
 expect(screen.getByRole('heading',{name:'Online meeting'})).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Publish skill'})).toBeEnabled();
 expect(screen.queryByRole('textbox',{name:'Location name'})).not.toBeInTheDocument();
});

test('a disabled request button explains when a date has no availability',async()=>{
 realBooking({community:true,noSlots:true});flow('/booking?listing=7');
 await screen.findByText('Choose another date: there are no available times on this date.');
 expect(screen.getByRole('button',{name:'Request session'})).toBeDisabled();
 expect(screen.getByRole('button',{name:'Request session'})).toHaveAttribute('aria-describedby','booking-request-help');
});
