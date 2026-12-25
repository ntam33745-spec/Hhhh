import React, { useState } from "react";

export default function CounterCard() {
  const [count, setCount] = useState(0);
  const [note, setNote] = useState("Sẵn sàng thử nghiệm React");

  return (
    <div style={{
      fontFamily: "system-ui, -apple-system, sans-serif",
      background: "#15171c",
      color: "#f4f4f5",
      padding: "24px",
      borderRadius: "16px",
      border: "1px solid #27272a",
      maxWidth: "380px",
      margin: "24px auto",
    }}>
      <div style={{ fontSize: "12px", color: "#9ca3af", marginBottom: "6px" }}>
        Thành phần React trực tiếp
      </div>
      <h2 style={{ fontSize: "20px", fontWeight: 600, margin: "0 0 12px" }}>
        Bộ đếm CodeDock
      </h2>
      <div style={{ fontSize: "40px", fontWeight: 700, marginBottom: "16px", fontVariantNumeric: "tabular-nums" }}>
        {count}
      </div>
      <p style={{ fontSize: "13px", color: "#a1a1aa", marginBottom: "16px" }}>{note}</p>
      <div style={{ display: "flex", gap: "8px" }}>
        <button
          onClick={() => { setCount(c => c + 1); setNote("Đã tăng +1 trực tiếp"); }}
          style={{ flex: 1, padding: "10px 14px", borderRadius: "10px", border: "none", background: "#3b82f6", color: "#fff", fontWeight: 600, cursor: "pointer" }}
        >
          Tăng +1
        </button>
        <button
          onClick={() => { setCount(0); setNote("Đã đặt lại về 0"); }}
          style={{ padding: "10px 14px", borderRadius: "10px", border: "1px solid #3f3f46", background: "transparent", color: "#e4e4e7", cursor: "pointer" }}
        >
          Đặt lại
        </button>
      </div>
    </div>
  );
}
