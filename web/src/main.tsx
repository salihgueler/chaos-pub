import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { HtmlProbe } from "./dev/HtmlProbe";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root missing from index.html");
const probe = new URLSearchParams(window.location.search).get("probe");
createRoot(root).render(
  <StrictMode>
    {probe === "html" ? <HtmlProbe /> : <App />}
  </StrictMode>,
);
