import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Explore from "./explore";
test("learning cost filters use the new price, rather than the smaller teaching reward", async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => [
      {
        listing_id: "1",
        title: "Short photography",
        teacher_name: "Alex",
        category: "Photography",
        duration_minutes: 30,
        point_cost: "7.5",
        session_mode: "online",
        difficulty: "Beginner",
      },
      {
        listing_id: "2",
        title: "Long photography",
        teacher_name: "Alex",
        category: "Photography",
        duration_minutes: 60,
        point_cost: "15",
        session_mode: "online",
        difficulty: "Beginner",
      },
    ],
  }));
  render(
    <MemoryRouter>
      <Explore />
    </MemoryRouter>,
  );
  await screen.findByText("Short photography");
  fireEvent.click(screen.getByRole("button", { name: "Filters" }));
  fireEvent.click(
    screen.getByRole("button", { name: "15 points", exact: true }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Show matching skills" }));
  expect(screen.getByText("Short photography")).toBeInTheDocument();
  expect(screen.queryByText("Long photography")).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "7.5 points", exact: true }),
  ).not.toBeInTheDocument();
});

test('the free community filter excludes standard listings',async()=>{
 global.fetch=jest.fn(async()=>({ok:true,json:async()=>[
 {listing_id:'1',title:'Volunteer photography',teacher_name:'Alex',category:'Photography',duration_minutes:60,point_cost:'15',session_mode:'online',difficulty:'Beginner',is_community:true},
 {listing_id:'2',title:'Standard photography',teacher_name:'Alex',category:'Photography',duration_minutes:60,point_cost:'15',session_mode:'online',difficulty:'Beginner',is_community:false}
 ]}));
 render(<MemoryRouter><Explore/></MemoryRouter>);
 await screen.findByText('Volunteer photography');
 fireEvent.click(screen.getByRole('button',{name:'Filters'}));
 fireEvent.click(screen.getByRole('button',{name:'Free community sessions',exact:true}));
 fireEvent.click(screen.getByRole('button',{name:'Show matching skills'}));
 expect(screen.getByText('Volunteer photography')).toBeInTheDocument();
 expect(screen.queryByText('Standard photography')).not.toBeInTheDocument();
});
