import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import TeachingSkills from "./TeachingSkills";
const skill = {
  listing_id: "17",
  title: "Photography basics",
  description: "Camera settings and composition.",
  category: "Photography",
  difficulty: "Beginner",
  session_mode: "online",
  duration_minutes: 30,
  point_cost: "7.5",
};
function response(listings) {
  return { ok: true, json: async () => ({ listings }) };
}
afterEach(() => jest.restoreAllMocks());
test("loads saved skills with their real duration and reward instead of the sample skating card", async () => {
  global.fetch = jest.fn(async () => response([skill]));
  render(<MemoryRouter><TeachingSkills /></MemoryRouter>);
  expect(
    await screen.findByRole("heading", { name: "Photography basics" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Camera settings and composition."),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Earn 7.5 points when you teach this session"),
  ).toBeInTheDocument();
  expect(screen.getByText(/Online · 30 minutes/)).toBeInTheDocument();
  expect(screen.queryByText("Skating basics")).not.toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith(
    "/api/teaching-listings",
    expect.objectContaining({ credentials: "same-origin" }),
  );
});
test("shows a real empty state for a new teacher", async () => {
  global.fetch = jest.fn(async () => response([]));
  render(<MemoryRouter><TeachingSkills /></MemoryRouter>);
  expect(
    await screen.findByText(/haven’t published any active skills/),
  ).toBeInTheDocument();
  expect(screen.queryByRole("article")).not.toBeInTheDocument();
});
test("a failed load can be retried without showing invented skills", async () => {
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Please log in." }),
    })
    .mockResolvedValueOnce(response([skill]));
  render(<MemoryRouter><TeachingSkills /></MemoryRouter>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Please log in.");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(
    await screen.findByRole("heading", { name: "Photography basics" }),
  ).toBeInTheDocument();
});
test("returning to the profile refreshes newly published or hidden listings", async () => {
  global.fetch = jest
    .fn()
    .mockResolvedValueOnce(response([skill]))
    .mockResolvedValueOnce(response([]));
  render(<MemoryRouter><TeachingSkills /></MemoryRouter>);
  await screen.findByRole("heading", { name: "Photography basics" });
  fireEvent(window, new Event("focus"));
  await waitFor(() =>
    expect(
      screen.queryByRole("heading", { name: "Photography basics" }),
    ).not.toBeInTheDocument(),
  );
  expect(
    await screen.findByText(/haven’t published any active skills/),
  ).toBeInTheDocument();
});

test('a community listing does not promise the nominal teaching reward',async()=>{
 global.fetch=jest.fn(async()=>response([{...skill,is_community:true}]));
 render(<MemoryRouter><TeachingSkills/></MemoryRouter>);
 expect(await screen.findByText('Free community session · No points earned or spent')).toBeInTheDocument();
 expect(screen.queryByText('Earn 7.5 points when you teach this session')).not.toBeInTheDocument();
});
