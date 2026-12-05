import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import Intro from "./pages/intro";
import { MemoryRouter, Routes, Route } from "react-router-dom";

let observer;
let disconnect;
let scrollIntoView;
let reduced;
beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ user: { userId: "2" } }) });
  reduced = false;
  window.matchMedia = jest.fn(() => ({
    matches: reduced,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
  disconnect = jest.fn();
  window.IntersectionObserver = jest.fn((callback) => {
    observer = callback;
    return { observe: jest.fn(), disconnect };
  });
  scrollIntoView = jest.fn();
  Element.prototype.scrollIntoView = scrollIntoView;
  Element.prototype.getBoundingClientRect = function () {
    return {
      top: ["discover", "share", "points", "login"].indexOf(this.id) * 1000,
    };
  };
});

test("renders every chapter and navigates with next, skip, dots and replay", () => {
  render(<MemoryRouter><Routes><Route path="/" element={<Intro />} /><Route path="/homepage" element={<h1>Demo home</h1>} /></Routes></MemoryRouter>);
  expect(screen.getAllByRole("region")).toHaveLength(4);
  fireEvent.click(screen.getByRole("button", { name: "Keep exploring" }));
  expect(scrollIntoView.mock.instances[0].id).toBe("share");
  fireEvent.click(screen.getByRole("button", { name: "Skip intro" }));
  expect(scrollIntoView.mock.instances[1].id).toBe("login");
  fireEvent.click(screen.getByRole("button", { name: "Skill points" }));
  expect(scrollIntoView.mock.instances[2].id).toBe("points");
  fireEvent.click(
    screen.getByRole("button", { name: "Replay the introduction" }),
  );
  expect(scrollIntoView.mock.instances[3].id).toBe("discover");
});

test("toggles password and logs in without retaining the password", async () => {
  render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<Intro />} />
        <Route path="/homepage" element={<h1>Demo home</h1>} />
      </Routes>
    </MemoryRouter>
  );

  const skipButton = screen.queryByRole("button", { name: /skip intro/i });
  if (skipButton) {
    fireEvent.click(skipButton);
  }

  const password = screen.getByLabelText(/^password/i);
  fireEvent.change(screen.getByLabelText(/email address/i), {
    target: { value: "test@example.com" },
  });
  fireEvent.change(password, { target: { value: "test-password" } });

  fireEvent.click(screen.getByRole("button", { name: /show password/i }));
  expect(password).toHaveAttribute("type", "text");

  fireEvent.click(screen.getByRole("button", { name: /hide password/i }));
  expect(password).toHaveAttribute("type", "password");

  fireEvent.click(screen.getByRole("button", { name: /log in/i }));
  expect(await screen.findByRole("heading", { name: "Demo home" })).toBeInTheDocument();
  expect(screen.queryByLabelText(/^password/i)).not.toBeInTheDocument();
});

test("reveals chapters and cleans up observers and animation timers on unmount", () => {
  jest.useFakeTimers();
  const { container, unmount } = render(
    <React.StrictMode>
      <MemoryRouter><Intro /></MemoryRouter>
    </React.StrictMode>,
  );
  const chapter = container.querySelector(".chapter");
  act(() => observer([{ target: chapter, isIntersecting: true }]));
  expect(chapter).toHaveClass("is-visible");
  fireEvent.click(screen.getByRole("button", { name: "Keep exploring" }));
  expect(container.querySelector(".ripple")).toBeInTheDocument();
  unmount();
  expect(disconnect).toHaveBeenCalledTimes(2);
  expect(jest.getTimerCount()).toBe(0);
  jest.useRealTimers();
});

test("respects reduced motion during navigation", () => {
  reduced = true;
  const { container } = render(<MemoryRouter><Routes><Route path="/" element={<Intro />} /><Route path="/homepage" element={<h1>Demo home</h1>} /></Routes></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "Keep exploring" }));
  expect(scrollIntoView).toHaveBeenCalledWith({
    behavior: "auto",
    block: "start",
  });
  expect(container.querySelector(".ripple")).not.toBeInTheDocument();
});


test("direct login opens the login chapter without replaying the introduction", () => {
  render(<MemoryRouter><Intro startAtLogin /></MemoryRouter>);
  expect(scrollIntoView.mock.instances[0].id).toBe("login");
  expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "instant", block: "start" });
});
