'use client';

import { Panel, Badge, SectionHeader, EmptyState } from '@/components/ui/primitives';
import { useLive } from '@/lib/use-live';
import { cn } from '@/lib/format';

type StatusResponse = {
  auth: { deployed: boolean; note: string };
  envPresence: Record<string, boolean>;
  note: string;
};

const ARCHITECTURE = [
  { id: 'auth', title: 'Authenticated APIs', detail: 'Service-to-service authentication between CODE-F and XYROX Core. OAuth 2.0 client credentials or mTLS. No implicit or API-key-only trust.' },
  { id: 'version', title: 'Versioned endpoints', detail: 'All XYROX Core endpoints versioned (/v1/...). Backward-incompatible changes require a new major version. CODE-F pins to a compatible version.' },
  { id: 'scopes', title: 'Explicit permission scopes', detail: 'Every call requires a scope grant. Scopes are enumerated and revocable. Undeclared scopes are refused at the XYROX Core boundary.' },
  { id: 'mtls', title: 'Secure service-to-service communication', detail: 'Mutual TLS with per-service certificates. Endpoint validation on both sides. Certificate rotation policy.' },
  { id: 'audit', title: 'Audit trails', detail: 'Every inbound and outbound call logged with timestamp, caller, scope, request id, outcome. Immutable log retained for institutional audit.' },
  { id: 'monitor', title: 'Connection monitoring', detail: 'Health check endpoint, connection state transition log, and disconnect event notification. UI reflects honest state.' },
  { id: 'revoke', title: 'Disconnect and revoke controls', detail: 'One-click disconnect from the CODE-F side that revokes the CODE-F scope grants at XYROX Core. Revocation is a server-side operation.' },
];

export default function CoreIntegrationPage() {
  const status = useLive<StatusResponse>('/api/settings/status', 30000);
  const presence = status.data?.envPresence ?? {};

  return (
    <div className="space-y-3">
      <SectionHeader
        title="XYROX Core Integration"
        description="Future authenticated connection from CODE-F to the main XYROX AI ecosystem when XYROX Core becomes available. CODE-F runs independently and does not depend on XYROX Core."
        right={<Badge tone="neg">NOT CONNECTED</Badge>}
      />

      <div className="border border-neg/50 bg-neg/10 px-3 py-2 text-xs text-neg">
        <div className="font-semibold">XYROX CORE NOT CONNECTED</div>
        <div className="mt-0.5 text-t1">
          No connection to XYROX Core exists. CODE-F operates as a standalone system.
          When XYROX Core is available, this page will host the authenticated, scoped, audited connection described below.
        </div>
      </div>

      <Panel title="Connection status" subtitle="From server-side env presence check" density="tight">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-line">
                <th className="cf-label px-2 py-1.5 text-left">Setting</th>
                <th className="cf-label px-2 py-1.5 text-left">State</th>
                <th className="cf-label px-2 py-1.5 text-left">Note</th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-line/60">
                <td className="px-2 py-1 font-semibold text-t0">XYROX Core URL</td>
                <td className="px-2 py-1"><Badge tone={presence.CODEF_CORE_URL ? 'pos' : 'neg'}>{presence.CODEF_CORE_URL ? 'SET' : 'NOT SET'}</Badge></td>
                <td className="px-2 py-1 text-2xs text-t2">CODEF_CORE_URL environment variable. No live endpoint is called.</td>
              </tr>
              <tr className="border-b border-line/60">
                <td className="px-2 py-1 font-semibold text-t0">Permission scope</td>
                <td className="px-2 py-1"><Badge tone={presence.CODEF_CORE_SCOPE ? 'pos' : 'neg'}>{presence.CODEF_CORE_SCOPE ? 'SET' : 'NOT SET'}</Badge></td>
                <td className="px-2 py-1 text-2xs text-t2">CODEF_CORE_SCOPE. Explicit grant only; no implicit trust.</td>
              </tr>
              <tr className="border-b border-line/60">
                <td className="px-2 py-1 font-semibold text-t0">Connection state</td>
                <td className="px-2 py-1"><Badge tone="neg">NOT CONNECTED</Badge></td>
                <td className="px-2 py-1 text-2xs text-t2">No client or server-side transport exists in this phase.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Architecture requirements" subtitle="The contract under which the future connection will be built" density="tight">
        <ul className="space-y-2">
          {ARCHITECTURE.map((a) => (
            <li key={a.id} className="border border-line bg-bg1 p-2.5">
              <div className="text-xs font-semibold text-t0">{a.title}</div>
              <div className="mt-0.5 text-2xs text-t1">{a.detail}</div>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="Risk authority independence" subtitle="Non-negotiable architectural invariant" density="tight">
        <div className="border border-accent/40 bg-accent/5 p-3 text-xs text-t1">
          <div className="text-t0 font-semibold">XYROX Core will never bypass CODE-F's independent risk engine.</div>
          <p className="mt-1.5">
            The CODE-F risk authority runs independently of XYROX Core and is fail-closed. No message from XYROX Core - including a strategy signal, a portfolio update, or an operational command - can pre-empt a hard risk rejection.
            Risk acceptance is always evaluated by CODE-F at the boundary of the execution engine, regardless of the source of a signal.
          </p>
        </div>
      </Panel>

      <div className="grid gap-3 lg:grid-cols-2">
        <Panel title="Controls" subtitle="All disabled — no connection exists" density="tight">
          <div className="space-y-2">
            {[
              { label: 'Connect to XYROX Core', reason: 'No endpoint configured. Requires CODEF_CORE_URL and CODEF_CORE_SCOPE.' },
              { label: 'Test connection', reason: 'Requires configured endpoint and credentials.' },
              { label: 'View scopes', reason: 'No scopes granted. Scopes are provisioned server-side at XYROX Core.' },
              { label: 'Disconnect', reason: 'No connection to disconnect.' },
              { label: 'Revoke scope', reason: 'No granted scopes.' },
            ].map((c) => (
              <div key={c.label} className="flex items-center justify-between gap-3 border border-line bg-bg1 px-2 py-1.5">
                <div className="min-w-0">
                  <div className="text-xs text-t1">{c.label}</div>
                  <div className="text-2xs text-t2">{c.reason}</div>
                </div>
                <button type="button" disabled aria-disabled="true"
                  className="cursor-not-allowed border border-line bg-bg1 px-2 py-1 text-2xs font-semibold uppercase tracking-wider text-t2"
                  title={c.reason}>
                  DISABLED
                </button>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Independence" subtitle="Why this matters" density="tight">
          <div className="space-y-2 text-xs text-t1">
            <p>
              CODE-F is a standalone financial intelligence and algorithmic trading system. It does not depend on XYROX Core to function.
            </p>
            <p>
              Every workspace you have explored in this application - market data, AI intelligence, strategy lab, risk management, execution monitoring, portfolio, notifications - operates with its own adapters and its own state.
            </p>
            <p>
              The XYROX Core integration, when enabled, will be an additive connection: it will surface information and functionality from XYROX Core inside CODE-F. It will never replace or bypass CODE-F's own services.
            </p>
            <p className={cn('text-warn')}>
              If XYROX Core is unavailable, CODE-F continues to run. If the connection is revoked, CODE-F continues to run.
            </p>
          </div>
        </Panel>
      </div>

      <Panel title="Deployment prerequisites" subtitle="What is required before this page becomes connectable" density="tight">
        <ul className="space-y-1 text-xs text-t1">
          <li>· XYROX Core to expose authenticated, versioned endpoints with defined scopes.</li>
          <li>· CODE-F to be provisioned with a service identity and the correct scope grants at XYROX Core.</li>
          <li>· Server-side environment variables CODEF_CORE_URL and CODEF_CORE_SCOPE to be set.</li>
          <li>· CODE-F's own risk authority and execution engine to be deployed (Phase 5) so the invariant above is meaningful.</li>
          <li>· Certificate material for mTLS if mutual TLS is the chosen transport.</li>
          <li>· Audit log sink configured for both sides.</li>
        </ul>
      </Panel>
    </div>
  );
}