import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fox-mall/admin/index.css";
import App from "@fox-mall/admin";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
