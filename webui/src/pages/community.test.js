import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Community from "./community";

function open(path = "/community", role = "student") {
  global.fetch = jest.fn(async (url, options) => {
    if (url === "/api/auth/me")
      return {
        ok: true,
        json: async () => ({ user: { userId: "2", name: "Sam", role } }),
      };
    if (url.startsWith("/api/report-options"))
      return {
        ok: true,
        json: async () => ({
          listings: [{ id: "1", label: "Photography basics" }],
          reviews: [],
        }),
      };
    if (url === "/api/admin/users")
      return {
        ok: true,
        json: async () => ({
          users: [
            {
              user_id: "2",
              name: "Sam",
              email: "sam@example.com",
              role,
              account_status: "active",
            },
          ],
        }),
      };
    if (url === "/api/moderation/actions")
      return { ok: true, json: async () => ({ actions: [] }) };
    if (url === "/api/reports" && options.method === "POST")
      return { ok: true, json: async () => ({ report: { report_id: "8" } }) };
    return { ok: true, json: async () => ({ reports: [] }) };
  });
  render(
    <MemoryRouter initialEntries={[path]}>
      <Community />
    </MemoryRouter>,
  );
}
afterEach(() => jest.restoreAllMocks());
test("ordinary users cannot open administration or request its data", async () => {
  open("/administration");
  expect(
    await screen.findByRole("heading", { name: "Access restricted" }),
  ).toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalledWith("/api/admin/users", expect.anything());
});
test("moderators cannot open administrator account management", async () => {
  open("/administration", "moderator");
  expect(
    await screen.findByRole("heading", { name: "Access restricted" }),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Account management" }),
  ).not.toBeInTheDocument();
});
test("a report sends only content selection and reason, then shows the saved report number", async () => {
  open("/community?type=listing&id=1");
  await screen.findByRole("heading", { name: "Photography basics" });
  expect(screen.queryByLabelText("Content to report")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Reason for reporting"), {
    target: { value: "Misleading information" },
  });
  fireEvent.change(screen.getByLabelText("What is your concern?"), {
    target: { value: "This description is misleading." },
  });
  fireEvent.click(screen.getByRole("button", { name: "Submit report" }));
  expect(await screen.findByRole("status")).toHaveTextContent(
    "Report #8 submitted",
  );
  expect(fetch).toHaveBeenCalledWith(
    "/api/reports",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        targetType: "listing",
        targetId: "1",
        reason: "Misleading information: This description is misleading.",
      }),
    }),
  );
});
test("administrator cannot edit their own account in the page", async () => {
  open("/administration", "admin");
  fireEvent.click(await screen.findByRole("button", { name: /Sam · You/ }));
  expect(
    await screen.findByText(
      "Your account. Another administrator must change your access.",
    ),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Save role" }),
  ).not.toBeInTheDocument();
});
test("moderator sees the queue and empty state with no administrator controls", async () => {
  open("/moderation", "moderator");
  expect(
    await screen.findByText("No open reports. You’re up to date."),
  ).toBeInTheDocument();
  await waitFor(() =>
    expect(fetch).toHaveBeenCalledWith(
      "/api/moderation/reports",
      expect.anything(),
    ),
  );
  expect(
    screen.queryByRole("link", { name: "Account management" }),
  ).not.toBeInTheDocument();
});

test("reports hub directs users to the content instead of offering a content dropdown", async () => {
  open();
  expect(
    await screen.findByRole("heading", {
      name: "Report from the content itself",
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Explore skills →" }),
  ).toHaveAttribute("href", "/explore");
  expect(fetch).not.toHaveBeenCalledWith(
    "/api/report-options",
    expect.anything(),
  );
});
test("account directory can be searched before opening a focused account panel", async () => {
  open("/administration", "admin");
  await screen.findByRole("button", { name: /Sam · You/ });
  fireEvent.change(screen.getByRole("searchbox", { name: "Search accounts" }), {
    target: { value: "not-a-person" },
  });
  expect(
    screen.getByRole("heading", { name: "No matching accounts" }),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText("Account details")).not.toBeInTheDocument();
});
beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute("open");
  };
});
test("moderators inspect content and confirm a reasoned decision before hiding it", async () => {
  const report = {
    report_id: "8",
    subject: "Photography basics",
    listing_id: "1",
    listing_description: "Learn your camera settings.",
    reason: "Misleading information",
    status: "open",
    content_status: "active",
  };
  let hidden = false;
  global.fetch = jest.fn(async (url, options = {}) => {
    let data = {};
    if (url === "/api/auth/me")
      data = { user: { userId: "4", name: "Morgan", role: "moderator" } };
    else if (url === "/api/moderation/actions") data = { actions: [] };
    else if (options.method === "PATCH") {
      hidden = true;
      data = { message: "Content hidden and report resolved." };
    } else
      data = { reports: [{ ...report, status: hidden ? "resolved" : "open" }] };
    return { ok: true, json: async () => data };
  });
  render(
    <MemoryRouter initialEntries={["/moderation"]}>
      <Community />
    </MemoryRouter>,
  );
  expect(
    await screen.findByText("Learn your camera settings."),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Decision reason"), {
    target: { value: "Confirmed misleading description." },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "Hide content & resolve" }),
  );
  expect(hidden).toBe(false);
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "hidden from public discovery",
  );
  fireEvent.click(screen.getByRole("button", { name: "Confirm change" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Content hidden");
  expect(fetch).toHaveBeenCalledWith(
    "/api/moderation/reports/8",
    expect.objectContaining({
      method: "PATCH",
      body: JSON.stringify({
        action: "hide",
        reason: "Confirmed misleading description.",
      }),
    }),
  );
});
