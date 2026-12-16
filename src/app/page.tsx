import React from "react";
import { getIntegrationStatus, loadState, readWorkspaceFiles } from "@/lib/store";
import { OpenMuseApp } from "@/components/OpenMuseApp";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const state = loadState();
  const workspace = readWorkspaceFiles();
  const integrations = getIntegrationStatus(state);

  return (
    <OpenMuseApp
      initialState={state}
      initialWorkspace={workspace}
      initialIntegrations={integrations}
    />
  );
}
