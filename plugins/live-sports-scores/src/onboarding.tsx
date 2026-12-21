import type { ViewContext } from "ardia/ui";
import { Icon } from "ardia/widgets";
import { LEAGUES, POPULAR_TEAMS, teamKey } from "./leagues";
import type { FooterCorner, LeagueId, PlacementMode, SportsPrefs } from "./leagues";

export interface OnboardingProps {
  initialPrefs: SportsPrefs;
  onFinish: (prefs: SportsPrefs) => void;
  onCancel: () => void;
}

const PLACEMENT_OPTIONS: ReadonlyArray<{
  id: PlacementMode;
  icon: string;
  title: string;
  badge?: string;
  desc: string;
}> = [
  {
    id: "live-card",
    icon: "sidebar.left",
    title: "Live Card + Icon",
    badge: "Facet-style",
    desc: "Live activity card above footer when pinned or favorite games are live; auto-hides to 0px when idle.",
  },
  {
    id: "icon-only",
    icon: "sportscourt",
    title: "Icon + Popover Only",
    desc: "Clean footer icon with a subtle live dot. Click anytime to view scores.",
  },
  {
    id: "dock",
    icon: "sidebar.right",
    title: "Right Dock + Icon",
    desc: "Full side-panel scoreboard dock beside your active webpage plus the footer icon.",
  },
];

function toggleArrayItem<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function StepDots(props: { step: number }) {
  return (
    <div class="flex flex-row items-center gap-1">
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          class={
            idx === props.step
              ? "h-[4px] w-[16px] rounded-full bg-accent"
              : idx < props.step
                ? "h-[4px] w-[8px] rounded-full bg-foreground opacity-50"
                : "h-[4px] w-[8px] rounded-full bg-border"
          }
        />
      ))}
    </div>
  );
}

function PlacementStep(props: {
  placement: PlacementMode;
  footerCorner: FooterCorner;
  onSelectPlacement: (mode: PlacementMode) => void;
  onSelectCorner: (corner: FooterCorner) => void;
}) {
  return (
    <div class="flex flex-col gap-2">
      <div class="text-[11px] text-muted">
        Choose where live sports scores appear in Ardia:
      </div>
      <div class="flex flex-col gap-1.5">
        {PLACEMENT_OPTIONS.map((opt) => {
          const active = props.placement === opt.id;
          return (
            <div
              key={opt.id}
              class={
                active
                  ? "flex flex-row items-start gap-2.5 px-2.5 py-2 rounded-[8px] bg-surface border border-accent cursor-pointer"
                  : "flex flex-row items-start gap-2.5 px-2.5 py-2 rounded-[8px] bg-surface border border-border hover:bg-surface-hover cursor-pointer"
              }
              onClick={() => props.onSelectPlacement(opt.id)}
            >
              <div class="pt-0.5 shrink-0">
                <Icon
                  name={opt.icon}
                  size={13}
                  color={active ? "accent" : "foreground"}
                />
              </div>
              <div class="flex flex-col gap-0.5 min-w-0 flex-1">
                <div class="flex flex-row items-center gap-1.5">
                  <div class="text-[11px] font-semibold text-foreground">
                    {opt.title}
                  </div>
                  {opt.badge ? (
                    <div class="px-1.5 py-0.5 rounded-[4px] bg-background border border-border text-[9px] text-accent">
                      {opt.badge}
                    </div>
                  ) : null}
                </div>
                <div class="text-[10px] text-muted">{opt.desc}</div>
              </div>
            </div>
          );
        })}
      </div>

      <div class="flex flex-row items-center justify-between gap-2 pt-1">
        <div class="text-[10px] text-muted">Footer icon slot</div>
        <div class="flex flex-row items-center gap-1">
          <CornerChip
            label="Beside Sync"
            active={props.footerCorner === "beside-sync"}
            onClick={() => props.onSelectCorner("beside-sync")}
          />
          <CornerChip
            label="Far Right"
            active={props.footerCorner === "far-right"}
            onClick={() => props.onSelectCorner("far-right")}
          />
        </div>
      </div>
    </div>
  );
}

function CornerChip(props: { label: string; active: boolean; onClick: () => void }) {
  return (
    <div
      class={
        props.active
          ? "px-2 py-0.5 rounded-[6px] bg-surface border border-accent text-[10px] font-medium text-foreground cursor-pointer"
          : "px-2 py-0.5 rounded-[6px] bg-surface border border-border text-[10px] text-muted hover:bg-surface-hover cursor-pointer"
      }
      onClick={props.onClick}
    >
      {props.label}
    </div>
  );
}

function LeaguesStep(props: {
  selected: readonly LeagueId[];
  onToggle: (league: LeagueId) => void;
}) {
  return (
    <div class="flex flex-col gap-2">
      <div class="flex flex-row items-center justify-between">
        <div class="text-[11px] text-muted">Pick leagues to follow:</div>
        <div class="text-[10px] text-accent font-medium">
          {props.selected.length} selected
        </div>
      </div>
      <div class="flex flex-row flex-wrap gap-1.5 max-h-[190px] overflow-y-scroll">
        {LEAGUES.map((league) => {
          const active = props.selected.includes(league.id);
          return (
            <div
              key={league.id}
              class={
                active
                  ? "flex flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] bg-surface border border-accent cursor-pointer"
                  : "flex flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] bg-surface border border-border hover:bg-surface-hover cursor-pointer"
              }
              onClick={() => props.onToggle(league.id)}
            >
              <Icon
                name={active ? "checkmark.circle" : "circle"}
                size={11}
                color={active ? "accent" : "muted"}
              />
              <div class="text-[11px] font-medium text-foreground">
                {league.label}
              </div>
              <div class="text-[9px] text-muted">{league.fullName}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ToggleRow(props: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      class="flex flex-row items-center justify-between gap-2 px-2.5 py-1.5 rounded-[8px] bg-surface border border-border hover:bg-surface-hover cursor-pointer"
      onClick={props.onToggle}
    >
      <div class="text-[10px] text-foreground">{props.label}</div>
      <Icon
        name={props.checked ? "checkmark.circle" : "circle"}
        size={12}
        color={props.checked ? "accent" : "muted"}
      />
    </div>
  );
}

function TeamsStep(props: {
  leagues: readonly LeagueId[];
  activeLeague: LeagueId;
  favoriteTeams: readonly string[];
  autoPinFavorites: boolean;
  notifyFavorites: boolean;
  onSelectLeague: (league: LeagueId) => void;
  onToggleTeam: (key: string) => void;
  onToggleAutoPin: () => void;
  onToggleNotify: () => void;
}) {
  const teamLeagues = props.leagues.filter((id) => Boolean(POPULAR_TEAMS[id]));
  const currentLeague = teamLeagues.includes(props.activeLeague)
    ? props.activeLeague
    : teamLeagues[0];
  const roster = currentLeague ? (POPULAR_TEAMS[currentLeague] ?? []) : [];

  return (
    <div class="flex flex-col gap-2">
      <div class="flex flex-row items-center justify-between">
        <div class="text-[11px] text-muted">Favorite teams (optional):</div>
        <div class="text-[10px] text-accent font-medium">
          {props.favoriteTeams.length} starred
        </div>
      </div>

      {teamLeagues.length > 0 && currentLeague ? (
        <div class="flex flex-col gap-1.5">
          <div class="flex flex-row flex-wrap gap-1">
            {teamLeagues.map((id) => {
              const isCurrent = id === currentLeague;
              return (
                <div
                  key={id}
                  class={
                    isCurrent
                      ? "px-2 py-0.5 rounded-[6px] bg-surface border border-accent text-[10px] font-semibold text-foreground cursor-pointer"
                      : "px-2 py-0.5 rounded-[6px] bg-surface border border-border text-[10px] text-muted hover:bg-surface-hover cursor-pointer"
                  }
                  onClick={() => props.onSelectLeague(id)}
                >
                  {id.toUpperCase()}
                </div>
              );
            })}
          </div>

          <div class="flex flex-row flex-wrap gap-1 max-h-[116px] overflow-y-scroll">
            {roster.map((team) => {
              const key = teamKey(currentLeague, team.abbr);
              const starred = props.favoriteTeams.includes(key);
              return (
                <div
                  key={key}
                  class={
                    starred
                      ? "flex flex-row items-center gap-1 px-2 py-1 rounded-[6px] bg-surface border border-accent cursor-pointer"
                      : "flex flex-row items-center gap-1 px-2 py-1 rounded-[6px] bg-surface border border-border hover:bg-surface-hover cursor-pointer"
                  }
                  onClick={() => props.onToggleTeam(key)}
                >
                  <Icon
                    name={starred ? "star.fill" : "star"}
                    size={10}
                    color={starred ? "warning" : "muted"}
                  />
                  <div class="text-[10px] font-medium text-foreground">
                    {team.name}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div class="px-2.5 py-2 rounded-[8px] bg-surface border border-border text-[10px] text-muted">
          Event-based leagues selected — you can pin any live event right from the scoreboard.
        </div>
      )}

      <div class="flex flex-col gap-1 pt-0.5">
        <ToggleRow
          label="Auto-pin live favorite games to sidebar card"
          checked={props.autoPinFavorites}
          onToggle={props.onToggleAutoPin}
        />
        <ToggleRow
          label="Notify on favorite game kickoff & final"
          checked={props.notifyFavorites}
          onToggle={props.onToggleNotify}
        />
      </div>
    </div>
  );
}

const STEP_TITLES = ["Placement", "Leagues", "Teams & Alerts"] as const;

export function OnboardingWizard(props: OnboardingProps, cx: ViewContext) {
  const [step, setStep] = cx.useState<number>(0);
  const [draft, setDraft] = cx.useState<SportsPrefs>(() => ({ ...props.initialPrefs }));
  const [teamTab, setTeamTab] = cx.useState<LeagueId>(
    () => props.initialPrefs.leagues[0] ?? "nfl",
  );

  const canAdvance = step !== 1 || draft.leagues.length > 0;
  const isLast = step === 2;

  function handleNext(): void {
    if (!canAdvance) return;
    if (isLast) {
      props.onFinish({ ...draft, onboarded: true });
      return;
    }
    setStep((s) => s + 1);
  }

  return (
    <div class="flex flex-col rounded-[12px] bg-background border border-border shadow-xl overflow-hidden">
      <div class="flex flex-row items-center justify-between gap-2 px-3 py-2.5">
        <div class="flex flex-row items-center gap-1.5 min-w-0">
          <Icon name="sportscourt.fill" size={13} color="accent" />
          <div class="text-xs font-semibold text-foreground whitespace-nowrap">
            Live Sports Setup
          </div>
          <div class="text-[10px] text-muted whitespace-nowrap">
            {STEP_TITLES[step]}
          </div>
        </div>
        <div class="flex flex-row items-center gap-2 shrink-0">
          <StepDots step={step} />
          <div
            class="flex flex-row items-center justify-center size-5 rounded-[6px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100"
            onClick={props.onCancel}
          >
            <Icon name="xmark" size={11} color="foreground" />
          </div>
        </div>
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="px-3 py-2.5">
        {step === 0 ? (
          <PlacementStep
            placement={draft.placement}
            footerCorner={draft.footerCorner}
            onSelectPlacement={(placement) => setDraft((d) => ({ ...d, placement }))}
            onSelectCorner={(footerCorner) => setDraft((d) => ({ ...d, footerCorner }))}
          />
        ) : step === 1 ? (
          <LeaguesStep
            selected={draft.leagues}
            onToggle={(league) =>
              setDraft((d) => ({ ...d, leagues: toggleArrayItem(d.leagues, league) }))
            }
          />
        ) : (
          <TeamsStep
            leagues={draft.leagues}
            activeLeague={teamTab}
            favoriteTeams={draft.favoriteTeams}
            autoPinFavorites={draft.autoPinFavorites}
            notifyFavorites={draft.notifyFavorites}
            onSelectLeague={setTeamTab}
            onToggleTeam={(key) =>
              setDraft((d) => ({
                ...d,
                favoriteTeams: toggleArrayItem(d.favoriteTeams, key),
              }))
            }
            onToggleAutoPin={() =>
              setDraft((d) => ({ ...d, autoPinFavorites: !d.autoPinFavorites }))
            }
            onToggleNotify={() =>
              setDraft((d) => ({ ...d, notifyFavorites: !d.notifyFavorites }))
            }
          />
        )}
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-row items-center justify-between gap-2 px-3 py-2">
        {step > 0 ? (
          <div
            class="flex flex-row items-center gap-1 px-2.5 py-1 rounded-[7px] bg-surface border border-border hover:bg-surface-hover cursor-pointer text-[11px] font-medium text-foreground"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            <Icon name="chevron.left" size={10} color="foreground" />
            <div>Back</div>
          </div>
        ) : (
          <div class="text-[10px] text-muted">Step 1 of 3</div>
        )}

        <div
          class={
            canAdvance
              ? "flex flex-row items-center gap-1 px-3 py-1 rounded-[7px] bg-accent text-[11px] font-semibold text-accent-foreground cursor-pointer hover:opacity-90"
              : "flex flex-row items-center gap-1 px-3 py-1 rounded-[7px] bg-surface border border-border text-[11px] text-muted opacity-50"
          }
          onClick={handleNext}
        >
          <div>{isLast ? "Finish Setup" : "Next"}</div>
          {!isLast ? <Icon name="chevron.right" size={10} color="accent-foreground" /> : null}
        </div>
      </div>
    </div>
  );
}
