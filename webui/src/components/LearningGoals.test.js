import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import LearningGoals from "./LearningGoals";

const listings = [
  { listing_id: "11", title: "Guitar lessons", category: "Music", teacher_name: "Alex" },
  { listing_id: "12", title: "Music theory", category: "Music", teacher_name: "Sam" },
  { listing_id: "13", title: "Piano lessons", category: "Music", teacher_name: "Taylor" },
];

beforeEach(() => {
  global.fetch = jest.fn(async (path, options = {}) => {
    if (path === "/api/goals" && options.method === "POST") {
      return {
        ok: true,
        json: async () => ({
          goal: {
            goal_id: "4",
            title: "Practice music",
            progress_percent: 0,
            completed_sessions: 0,
            target_sessions: 4,
            listings: [{ listing_id: "12", title: "Music theory" }],
          },
        }),
      };
    }
    if (path === "/api/goals") {
      return { ok: true, json: async () => ({ goals: [] }) };
    }
    if (path === "/api/goals/listings") {
      return { ok: true, json: async () => listings };
    }
    throw new Error(`Unexpected request: ${path}`);
  });
});

afterEach(() => {
  delete global.fetch;
});

test("searches and adds multiple listings to a new goal", async () => {
  render(<LearningGoals />);
  fireEvent.click(await screen.findByRole("button", { name: "+ Add Goal" }));
  fireEvent.change(screen.getByLabelText("What do you want to learn?"), {
    target: { value: "Practice music" },
  });
  fireEvent.change(screen.getByLabelText("Sessions to complete"), {
    target: { value: "4" },
  });
  fireEvent.change(screen.getByLabelText("Search active listings"), {
    target: { value: "guitar" },
  });

  fireEvent.click(await screen.findByRole("button", { name: "Add" }));
  expect(screen.getByText("Selected listings (1)")).toBeInTheDocument();
  expect(screen.getByText("Guitar lessons")).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Search active listings"), {
    target: { value: "theory" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));
  fireEvent.click(screen.getByRole("button", { name: "Remove Guitar lessons" }));
  expect(screen.getByText("Selected listings (1)")).toBeInTheDocument();
  expect(screen.getByText("Music theory")).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Create Goal" }));
  await screen.findByRole("heading", { name: "Practice music" });
  expect(screen.getByText("0 / 4")).toBeInTheDocument();
  expect(screen.getByText("Counting sessions from: Music theory")).toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith("/api/goals", expect.objectContaining({
    method: "POST",
    body: JSON.stringify({
      title: "Practice music",
      targetSessions: 4,
      listingIds: ["12"],
    }),
  }));
  expect(global.fetch).toHaveBeenCalledWith(
    "/api/goals/listings",
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
});

test("edits a goal title, target, and linked listings", async () => {
  const originalGoal = {
    goal_id: "4",
    title: "Practice music",
    progress_percent: 40,
    completed_sessions: 2,
    target_sessions: 5,
    listings: [
      { listing_id: "11", title: "Guitar lessons" },
      { listing_id: "12", title: "Music theory" },
    ],
  };
  const updatedGoal = {
    goal_id: "4",
    title: "Practice piano",
    progress_percent: 50,
    completed_sessions: 2,
    target_sessions: 4,
    listings: [
      { listing_id: "12", title: "Music theory" },
      { listing_id: "13", title: "Piano lessons" },
    ],
  };
  global.fetch = jest.fn(async (path, options = {}) => {
    if (path === "/api/goals/4" && options.method === "PATCH") {
      return { ok: true, json: async () => ({ goal: updatedGoal }) };
    }
    if (path === "/api/goals") {
      return { ok: true, json: async () => ({ goals: [originalGoal] }) };
    }
    if (path === "/api/goals/listings") {
      return { ok: true, json: async () => listings };
    }
    throw new Error(`Unexpected request: ${path}`);
  });

  render(<LearningGoals />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit Practice music goal" }));
  fireEvent.change(screen.getByLabelText("What do you want to learn?"), {
    target: { value: "Practice piano" },
  });
  fireEvent.change(screen.getByLabelText("Sessions to complete"), {
    target: { value: "4" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Remove Guitar lessons" }));
  fireEvent.change(screen.getByLabelText("Search active listings"), {
    target: { value: "piano" },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Add" }));
  fireEvent.click(screen.getByRole("button", { name: "Save Changes" }));

  await screen.findByRole("heading", { name: "Practice piano" });
  expect(screen.getByText("2 / 4")).toBeInTheDocument();
  expect(screen.getByText("Counting sessions from: Music theory, Piano lessons"))
    .toBeInTheDocument();
  expect(global.fetch).toHaveBeenCalledWith("/api/goals/4", expect.objectContaining({
    method: "PATCH",
    body: JSON.stringify({
      title: "Practice piano",
      targetSessions: 4,
      listingIds: ["12", "13"],
    }),
  }));
});
