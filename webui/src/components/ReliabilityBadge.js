import React from "react";
export default function ReliabilityBadge({ value, total }) {
  if (value == null) return <span>No attendance history yet</span>;
  return (
    <span>
      {Math.round(Number(value) * 100)}% reliable
      {total != null
        ? ` · ${total} recorded session${Number(total) === 1 ? "" : "s"}`
        : ""}
    </span>
  );
}
