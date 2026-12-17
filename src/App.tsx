import { useConvexAuth } from "convex/react";
import type { ReactNode } from "react";
import { Activity } from "./Activity";
import { Adopt } from "./Adopt";
import { Booted } from "./Booted";
import { Catalog } from "./Catalog";
import { CodePanel } from "./CodePanel";
import { Failover } from "./Failover";
import { Ips } from "./Ips";
import { LostAnswer } from "./LostAnswer";
import { ProviderView } from "./ProviderView";
import { type Region, regionsNamed } from "./regions";
import { Servers } from "./Servers";
import { SignIn } from "./SignIn";
import { Sweep } from "./Sweep";
import { ThemeToggle } from "./ThemeToggle";

const NPM = "https://www.npmjs.com/package/@sayedhfatimi/convex-fleet";
const COMPONENT_REPO = "https://github.com/sayedhfatimi/convex-fleet";
const DOCS = "https://convex-fleet.dev";
const DEMO_REPO = "https://github.com/sayedhfatimi/convex-fleet-demo";

/** A section: the live panel beside the code that drives it. */
function Demo({
  id,
  title,
  intro,
  code,
  children,
  open = false,
}: {
  id: string;
  title: string;
  intro: ReactNode;
  code: Region[];
  children: ReactNode;
  /** Shown signed out too (the catalog and the sign-in panel). */
  open?: boolean;
}) {
  return (
    <section className="demo" id={id} aria-labelledby={`${id}-title`}>
      <div className="live">
        <h2 id={`${id}-title`}>{title}</h2>
        <div className="intro">{intro}</div>
        <div className="panel">
          {open ? children : <SignedIn>{children}</SignedIn>}
        </div>
      </div>
      <div className="code-column">
        {code.map((entry) => (
          <CodePanel key={`${entry.file}#${entry.region}`} {...entry} />
        ))}
      </div>
    </section>
  );
}

/** The panel, once there is a session; until then, a pointer to start one. */
function SignedIn({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  if (isLoading) return <p className="muted">…</p>;
  if (!isAuthenticated) {
    return (
      <p className="muted">
        <a href="#signin">Start a demo session</a> to try this.
      </p>
    );
  }
  return children;
}

export function App() {
  return (
    <>
      <header className="site">
        <ThemeToggle />
        <h1>
          <img
            className="on-light"
            src="/brand/convex-fleet.svg"
            alt="convex-fleet"
          />
          <img
            className="on-dark"
            src="/brand/convex-fleet.on-dark.svg"
            alt="convex-fleet"
          />
        </h1>
        <p className="lede">
          Servers for Convex on Hetzner, AWS, Vultr, Linode, DigitalOcean and
          Google Compute Engine, with a register of every one and a sweep for
          the ones that leak. This page creates them on a simulated Hetzner, so
          nothing here costs anything.
        </p>
        <p>Everything below is live, beside the code that drives it.</p>
        <nav>
          <a href={NPM}>npm</a>
          <a href={COMPONENT_REPO}>Component on GitHub</a>
          <a href={DOCS}>Docs</a>
          <a href={DEMO_REPO}>This demo&apos;s source</a>
        </nav>
      </header>
      <main>
        <Demo
          id="catalog"
          title="The live catalog"
          intro={
            <p>
              The real catalog of five providers: types, locations, net prices
              in each account&apos;s own currency, and the stock signal exactly
              as the provider gives it (<code>true</code>, <code>false</code>,
              or unknown). A separate fleet of read-only accounts syncs it every
              hour; this table reads the component&apos;s own tables and calls
              no provider.
            </p>
          }
          code={regionsNamed(
            "catalog-fleet",
            "catalog-view",
            "catalog-credentials",
          )}
          open
        >
          <Catalog />
        </Demo>
        <Demo
          id="signin"
          title="Sign in"
          intro={
            <>
              <p>
                One button makes a throwaway Convex Auth account, with a
                username and password made in your browser that nobody keeps.
              </p>
              <p>
                Everything here is simulated: servers you create expire within
                10 minutes; your session and everything else is deleted after 24
                hours.
              </p>
            </>
          }
          code={regionsNamed("signup", "signed-in", "limits")}
          open
        >
          <SignIn />
        </Demo>
        <Demo
          id="servers"
          title="Servers in a region"
          intro={
            <p>
              Region <code>europe</code> has three candidates on two simulated
              Hetzner accounts. Each row moves from <code>requested</code> to{" "}
              <code>creating</code>, <code>created</code> and{" "}
              <code>booted</code>, or to <code>failed</code> with the
              component&apos;s reason, and shows the account and location it
              really landed in, the attempts before it, its cost at creation,
              its IP, and when it is deleted. Three at once at most.
            </p>
          }
          code={regionsNamed("create", "mine", "fleet")}
        >
          <Servers />
        </Demo>
        <Demo
          id="provider"
          title="The provider's view"
          intro={
            <p>
              What the simulated Hetzner holds for you, as its API lists it. The
              component runs its real Hetzner adapter against it, and every
              resource carries the fleet id and its row&apos;s token in its
              labels: that is how the sweep and reconciliation find it again.
            </p>
          }
          code={regionsNamed("provider-view", "fake-routes")}
        >
          <ProviderView />
        </Demo>
        <Demo
          id="failover"
          title="Failover"
          intro={
            <p>
              Mark <code>fsn1</code> or <code>nbg1</code> out of stock (for you
              only) and create again. The simulated Hetzner answers{" "}
              <code>412 resource_unavailable</code>, as Hetzner documents it:
              the first attempt&apos;s row is <code>failed</code>, the next
              candidate&apos;s row is created, and the id the create returned
              leads to it. The candidates are tried in their declared order.
            </p>
          }
          code={regionsNamed("region", "switches")}
        >
          <Failover />
        </Demo>
        <Demo
          id="lost"
          title="A lost answer"
          intro={
            <p>
              Arm it, then create: the simulated Hetzner makes the server, then
              answers <code>503</code>. The row becomes <code>unknown</code>,
              not <code>failed</code>, because the server may exist; only a
              lookup that still misses it after the grace would fail it. Within
              a couple of minutes <code>tick</code>, which runs every minute,
              finds it by its token and the row moves to <code>created</code>,
              with no second server.
            </p>
          }
          code={regionsNamed("jobs", "crons")}
        >
          <LostAnswer />
        </Demo>
        <Demo
          id="booted"
          title="The booted signal and its deadline"
          intro={
            <p>
              A server that calls home is <code>booted</code> 5 to 20 seconds
              after it is created: the simulated Hetzner reads the booted URL
              and its single-use token from the rendered boot script and POSTs
              the token to it once, in the body, as cloud-init would. The token
              never goes in the URL, which access logs record: a token in the
              query string, a replay or a wrong token all get the same 404. A
              server that never calls home has neither in its script, and raises{" "}
              <code>bootMissed</code> at the 2-minute deadline.
            </p>
          }
          code={regionsNamed("boot-script", "booted")}
        >
          <Booted />
        </Demo>
        <Demo
          id="ips"
          title="Keep the IP, lose the server"
          intro={
            <p>
              Reserve an IP, create a server with it, delete the server, and the
              IP&apos;s row stays live for the next one. A reserved IP lives 20
              minutes: the demo&apos;s own cron deletes it, after the server
              holding it.
            </p>
          }
          code={regionsNamed("create-ip", "ip-expiry")}
        >
          <Ips />
        </Demo>
        <Demo
          id="sweep"
          title="The sweep"
          intro={
            <p>
              Put servers straight into the simulated Hetzner, with no row in
              the register: one with this fleet&apos;s labels (a leak), one with
              another fleet&apos;s, one with none. Then sweep. Once the leak is
              older than the 1-minute grace it is deleted; the other two are
              reported and left alone; a live row&apos;s server is never
              touched.
            </p>
          }
          code={regionsNamed("plant", "sweep-now", "findings")}
        >
          <Sweep />
        </Demo>
        <Demo
          id="adopt"
          title="Adopt what is there"
          intro={
            <p>
              Plant a server the app didn&apos;t make, then adopt it by its
              provider id: its row is <code>adopted</code> and{" "}
              <code>protected</code>, this fleet&apos;s labels are set on it in
              place, and the sweep never deletes it. Delete answers{" "}
              <code>PROTECTED</code> until you unprotect it.
            </p>
          }
          code={regionsNamed("adopt", "owns")}
        >
          <Adopt />
        </Demo>
        <Demo
          id="activity"
          title="Activity"
          intro={
            <p>
              The fleet&apos;s <code>onEvent</code> writes these rows: status
              changes, <code>booted</code>, <code>bootMissed</code>,{" "}
              <code>attachFailed</code>, <code>deleteRefused</code>,{" "}
              <code>deleteStuck</code>, <code>sweepDeleted</code> and{" "}
              <code>sweepReported</code>, for your resources only.
            </p>
          }
          code={regionsNamed("on-event")}
        >
          <Activity />
        </Demo>
        <section className="limits" aria-labelledby="limits-title">
          <h2 id="limits-title">What this demo can&apos;t show, and why</h2>
          <ul>
            <li>
              <strong>Real servers</strong> on any provider: they cost money.
              Every server here is on a simulated Hetzner.
            </li>
            <li>
              <strong>
                The AWS, Vultr, Linode, DigitalOcean and Google Compute Engine
                create paths
              </strong>
              : the simulated provider speaks Hetzner only. The catalogs above
              are real; this demo syncs no Google catalog.
            </li>
            <li>
              <strong>Images and snapshots</strong>: no panel makes one.
            </li>
            <li>
              <strong>Tenants</strong> beyond you: one visitor, one tenant.
            </li>
            <li>
              <strong>Usage by tenant over time</strong>: sessions last a day.
            </li>
            <li>
              <strong>Dry-run sweeps</strong>: a dry run is a config switch, not
              a choice per run.
            </li>
            <li>
              <strong>Failover off Hetzner</strong>: the simulated provider
              speaks Hetzner only. Vultr, Linode and DigitalOcean fail over on
              capacity refusals, which were recorded live, but not on quota
              refusals; Google Compute Engine fails over on both. The move to a
              region&apos;s next candidate has only been unit-tested, on every
              provider.
            </li>
          </ul>
          <p>
            All of it is in the <a href={DOCS}>docs</a>.
          </p>
        </section>
      </main>
      <footer className="site">
        <p>
          No cookies, no analytics. Your sign-in stays in this browser&apos;s
          local storage. Nothing here is a real server. Everything is deleted 24
          hours after sign-up.
        </p>
        <a
          className="endorsement"
          href="https://valeon.blog/about/"
          aria-label="A Valeon project"
        >
          <img
            className="on-light"
            src="/brand/valeon-endorsement.svg"
            alt=""
          />
          <img
            className="on-dark"
            src="/brand/valeon-endorsement.on-dark.svg"
            alt=""
          />
        </a>
      </footer>
    </>
  );
}
