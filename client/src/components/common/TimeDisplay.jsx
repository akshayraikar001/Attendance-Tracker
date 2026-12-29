import React, { createContext, useContext } from "react";
import { formatTime } from "../../../../shared/time.js";

export const TimeFormatContext = createContext("12h");

export function useTimeFormatter() {
  const format = useContext(TimeFormatContext);
  return (value) => formatTime(value, format);
}

export function TimeInput({ value = "", onChange, ...props }) {
  const format = useContext(TimeFormatContext);
  const input = (
    <input {...props} type="time" value={value || ""} onChange={onChange} />
  );
  if (format === "24h") return input;
  return (
    <span
      className="native-time-display"
      data-display={value ? formatTime(value, "12h") : "Choose time"}
    >
      {input}
    </span>
  );
}
