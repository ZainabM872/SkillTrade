import React from "react";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import ExchangeChoice from "./ExchangeChoice";
const options = {
  listing: { duration_minutes: 60 },
  learningCost: 30,
  availablePoints: 0,
  swapOffers: [
    { listing_id: "8", title: "Guitar", duration_minutes: 60 },
    { listing_id: "9", title: "Short lesson", duration_minutes: 30 },
    { listing_id: "10", title: "Volunteer lesson", duration_minutes:60,is_community:true },
  ],
};
afterEach(() => jest.restoreAllMocks());
test("explains the fixed learning cost and offers a swap when credits are insufficient", () => {
  render(
    <MemoryRouter>
      <ExchangeChoice
        listingId="7"
        options={options}
        kind="points"
        onKindChange={() => {}}
        onReturnChange={() => {}}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("need more points");
  expect(screen.getByLabelText(/Use points/)).toBeChecked();
  expect(
    screen.getByText(/Teaching earns 15 points per hour. Learning-only sessions cost 30 points/),
  ).toBeInTheDocument();
});
test("only a complete return lesson with the matching duration can be submitted", async () => {
  const change = jest.fn();
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      listing: { session_mode: "online" },
      timezone: "America/Edmonton",
      slots: [{ start_time: "2030-12-01T20:00:00Z" }],
      locations: [],
    }),
  }));
  render(
    <MemoryRouter>
      <ExchangeChoice
        listingId="7"
        options={options}
        kind="swap"
        onKindChange={() => {}}
        onReturnChange={change}
      />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("option", { name: /Volunteer lesson/ })).not.toBeInTheDocument();
  expect(
    screen.queryByRole("option", { name: /Short lesson/ }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Skill you will teach"), {
    target: { value: "8" },
  });
  const time = await screen.findByLabelText(/Return lesson time/);
  expect(change).toHaveBeenLastCalledWith(null);
  fireEvent.change(time, { target: { value: "2030-12-01T20:00:00Z" } });
  await waitFor(() =>
    expect(change).toHaveBeenLastCalledWith({
      listingId: "8",
      startTime: "2030-12-01T20:00:00Z",
      mode: "online",
      locationId: null,
    }),
  );
  expect(fetch.mock.calls[0][0]).toContain("swapWith=7");
});
