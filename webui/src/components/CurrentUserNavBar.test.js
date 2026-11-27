import React from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import NavBar from "./NavBar";
import { CurrentUserProvider } from "../user/CurrentUser";
import styles from "../styles/navbar.module.css";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
});

test("loads the signed-in user's initials and current points", async () => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      user: {
        name: "  Morgan   Chen Rivera ",
        email: "morgan@example.com",
        points: 45,
      },
    }),
  });

  render(
    <MemoryRouter>
      <CurrentUserProvider>
        <NavBar />
      </CurrentUserProvider>
    </MemoryRouter>,
  );

  expect(await screen.findByText("MR")).toBeInTheDocument();
  expect(await screen.findByText("45 points")).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledWith("/api/auth/me", {
    credentials: "same-origin",
    cache: "no-store",
  });
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each([0, 7.5, 18])(
  "displays %i points and one initial for a single-word name",
  async (points) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        user: { name: "Élodie", email: "elodie@example.com", points },
      }),
    });

    render(
      <MemoryRouter>
        <CurrentUserProvider>
          <NavBar />
        </CurrentUserProvider>
      </MemoryRouter>,
    );

    expect(await screen.findByText("É")).toBeInTheDocument();
    expect(await screen.findByText(`${points} points`)).toBeInTheDocument();
  },
);

test("shows no account initials or balance when signed out", async () => {
  global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 401 });

  render(
    <MemoryRouter>
      <CurrentUserProvider>
        <NavBar />
      </CurrentUserProvider>
    </MemoryRouter>,
  );

  expect(screen.getByText("— points")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Your profile" }).textContent).toBe("");
});
