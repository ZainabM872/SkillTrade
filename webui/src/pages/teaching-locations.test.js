import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import TeachingLocations from "./teaching-locations";

const mockNavigate = jest.fn();

jest.mock("react-router-dom", () => ({
  ...jest.requireActual("react-router-dom"),
  useNavigate: () => mockNavigate,
}));

const key = "skilltrade.teachingLocations.v1";
const renderPage = (initialEntries = ["/"]) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <TeachingLocations />
    </MemoryRouter>
  );
const fields = () => screen.queryAllByRole("textbox", { name: "Location name" });

beforeEach(() => {
  localStorage.clear();
  mockNavigate.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("adds a location as a non-editable card and allows removing it", () => {
  renderPage();
  expect(fields()).toHaveLength(0);
  expect(screen.getByRole("button", { name: "Add a location" })).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Add a location" }));
  expect(fields()).toHaveLength(1);
  expect(fields()[0]).toHaveAttribute("placeholder", "e.g. Mac Hall, food court");
  const instructions = screen.getByRole("textbox", { name: /Meeting instructions/ });
  expect(instructions).toHaveAttribute("placeholder", "e.g. Meet by the main entrance, beside the west doors");

  fireEvent.click(screen.getByRole("button", { name: "Add location" }));
  expect(screen.getByRole("alert")).toHaveTextContent("Enter a location name");
  fireEvent.change(fields()[0], { target: { value: "  Mac Hall  " } });
  fireEvent.change(instructions, { target: { value: "  Food court entrance  " } });
  fireEvent.click(screen.getByRole("button", { name: "Add location" }));

  expect(fields()).toHaveLength(0);
  expect(screen.getAllByRole("heading", { name: "Mac Hall" }).length).toBeGreaterThan(0);
  expect(screen.getAllByText("Food court entrance").length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();

  fireEvent.click(screen.getByRole("button", { name: "Remove location 1" }));
  expect(screen.queryByRole("heading", { name: "Mac Hall" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
});

test("Continue saves added locations and navigates to review", () => {
  renderPage([{
    pathname: "/teach/meeting-details",
    state: {
      skill: { title: "Pottery" },
      duration: 60,
      availability: { Tue: ["14:00"] },
    },
  }]);

  fireEvent.click(screen.getByRole("button", { name: "Add a location" }));
  fireEvent.change(fields()[0], { target: { value: "Mac Hall" } });
  fireEvent.change(
    screen.getByRole("textbox", { name: /Meeting instructions/ }),
    { target: { value: "Food court entrance" } }
  );
  fireEvent.click(screen.getByRole("button", { name: "Add location" }));
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  const savedLocations = [{ name: "Mac Hall", note: "Food court entrance" }];
  expect(JSON.parse(localStorage.getItem(key))).toEqual(savedLocations);
  expect(mockNavigate).toHaveBeenCalledWith(
    "/teach/review-listing",
    expect.objectContaining({
      state: expect.objectContaining({
        skill: { title: "Pottery" },
        duration: 60,
        availability: { Tue: ["14:00"] },
        meetingLocations: savedLocations,
      }),
    })
  );
});

test("continues with existing browser-saved locations", () => {
  const savedLocations = [{ name: "Mac Hall", note: "Food court entrance" }];
  localStorage.setItem(key, JSON.stringify(savedLocations));
  renderPage([{
    pathname: "/teach/meeting-details",
    state: {
      skill: { title: "Pottery" },
      duration: 60,
      availability: { Tue: ["14:00"] },
    },
  }]);

  expect(screen.getAllByRole("heading", { name: "Mac Hall" }).length).toBeGreaterThan(0);
  expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));

  expect(mockNavigate).toHaveBeenCalledWith(
    "/teach/review-listing",
    expect.objectContaining({
      state: expect.objectContaining({ meetingLocations: savedLocations }),
    })
  );
});

test("keeps the draft recoverable when browser storage fails", () => {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Add a location" }));
  fireEvent.change(fields()[0], { target: { value: "TFDL" } });
  fireEvent.click(screen.getByRole("button", { name: "Add location" }));

  const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
  const write = jest
    .spyOn(Storage.prototype, "setItem")
    .mockImplementation(() => {
      throw new Error("Storage full");
    });

  try {
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(screen.getByRole("status")).toHaveTextContent("Could not save locations");
    expect(screen.getAllByRole("heading", { name: "TFDL" }).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    expect(mockNavigate).not.toHaveBeenCalled();
  } finally {
    write.mockRestore();
    consoleError.mockRestore();
  }

  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(JSON.parse(localStorage.getItem(key))).toEqual([{ name: "TFDL", note: "" }]);
  expect(mockNavigate).toHaveBeenCalledWith(
    "/teach/review-listing",
    expect.objectContaining({
      state: expect.objectContaining({
        meetingLocations: [{ name: "TFDL", note: "" }],
      }),
    })
  );
});

test("handles malformed saved data and links to existing app routes", () => {
  localStorage.setItem(key, "invalid JSON");
  renderPage();

  expect(fields()).toHaveLength(0);
  expect(screen.getByRole("link", { name: "Back to profile" })).toHaveAttribute("href", "/profile");
  expect(screen.getByRole("link", { name: "Help" })).toHaveAttribute("href", "/help");
});