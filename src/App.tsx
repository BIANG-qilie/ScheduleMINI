import { useEffect } from "react";
import { SettingsPage } from "@/pages/SettingsPage";
import { WidgetPage } from "@/pages/WidgetPage";
import { resolveView } from "@/lib/windows";
import { NearStartWatch } from "@/components/NearStartWatch";
import { UpdatePrompt, useAutoUpdateCheck } from "@/components/UpdatePrompt";

export default function App() {
  const view = resolveView();

  useEffect(() => {
    document.body.classList.toggle("widget-body", view === "widget");
    document.title = "念念笔记";
  }, [view]);

  if (view === "widget") {
    return <WidgetPage />;
  }
  return <MainWindow />;
}

function MainWindow() {
  useAutoUpdateCheck();
  return (
    <>
      <SettingsPage />
      <UpdatePrompt />
      <NearStartWatch />
    </>
  );
}
