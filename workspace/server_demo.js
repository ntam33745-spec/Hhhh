const items = [
  { name: "Đọc tài liệu", status: "Sẵn sàng" },
  { name: "Ghi trực tiếp", status: "Hoạt động" },
  { name: "Đồng bộ Git", status: "Tự động" },
];

console.log("Node.js", process.version, "- CodeDock Runtime");
for (const item of items) {
  console.log(`- ${item.name}: ${item.status}`);
}
