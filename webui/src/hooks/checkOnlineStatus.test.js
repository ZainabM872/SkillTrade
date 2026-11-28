import { renderHook, act } from "@testing-library/react";
import { useOnlineStatus } from "./checkOnlineStatus";

// Test that if omline -> hook = true
test("starts online", () => {
  const { result } = renderHook(() => useOnlineStatus());
  expect(result.current).toBe(true);
});

// If offline -> hook = false, but if online again -> hook = true
test("goes offline, then reconnects", () => {
  const { result } = renderHook(() => useOnlineStatus());

  act(() => {
    window.dispatchEvent(new Event("offline"));
  });
  expect(result.current).toBe(false);

  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  expect(result.current).toBe(true);
});
