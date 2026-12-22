import type { ViewContext } from "ardia/ui";
import { Icon, TextInput } from "ardia/widgets";
import { buildFavoriteSet, filterTeams } from "./espn";
import {
  AUTO_DISMISS_FINAL_OPTIONS,
  LEAGUES,
  LEAGUE_BY_ID,
  POPULAR_TEAMS,
  teamKey,
} from "./leagues";
import type {
  AutoDismissFinalMins,
  FooterCorner,
  LeagueId,
  PlacementMode,
  SportsPrefs,
  TeamOption,
} from "./leagues";
import type { EditableOnboardingPrefs } from "./store";

export interface OnboardingProps {
  initialPrefs: SportsPrefs;
  teamsByLeague: Partial<Record<LeagueId, TeamOption[]>>;
  loadingTeams: readonly LeagueId[];
  teamErrors: readonly LeagueId[];
  onLoadLeagueTeams: (league: LeagueId, forceRetry?: boolean) => void;
  onFinish: (prefs: EditableOnboardingPrefs) => void;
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
    desc: "Compact live score card anchored cleanly at the bottom of your sidebar right above the footer buttons whenever pinned or starred-team games are live (auto-hides to 0px when idle).",
  },
  {
    id: "icon-only",
    icon: "sportscourt",
    title: "Icon + Side Panel Only",
    desc: "Clean footer icon with a subtle live indicator dot. Click anytime to open or close the scoreboard side panel.",
  },
  {
    id: "dock",
    icon: "sidebar.right",
    title: "Always-Open Right Dock",
    desc: "Keeps the full Live Sports scoreboard docked beside your pages automatically when you open Ardia.",
  },
];

const STEP_META = [
  { title: "Placement", subtitle: "Step 1 of 3 · Choose where scores appear" },
  { title: "Leagues", subtitle: "Step 2 of 3 · Pick the leagues you follow" },
  { title: "Teams & Alerts", subtitle: "Step 3 of 3 · Favorite teams & notifications" },
] as const;

function toggleArrayItem<T>(list: readonly T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

function StepBar(props: { step: number }) {
  return (
    <div class="flex flex-row items-center gap-1.5">
      {[0, 1, 2].map((idx) => (
        <div
          key={idx}
          class={
            idx <= props.step
              ? "h-[3px] flex-1 rounded-full bg-accent"
              : "h-[3px] flex-1 rounded-full bg-border"
          }
        />
      ))}
    </div>
  );
}

function CornerChip(props: { label: string; active: boolean; onClick: () => void }) {
  return (
    <div
      class={
        props.active
          ? "flex-1 flex flex-row items-center justify-center px-2.5 py-1.5 rounded-[8px] bg-surface-hover border border-accent text-[11px] font-semibold text-foreground cursor-pointer"
          : "flex-1 flex flex-row items-center justify-center px-2.5 py-1.5 rounded-[8px] bg-surface border border-border text-[11px] text-muted hover:bg-surface-hover cursor-pointer"
      }
      onClick={props.onClick}
    >
      {props.label}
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
    <div class="flex flex-col gap-3">
      <div class="flex flex-col gap-2">
        {PLACEMENT_OPTIONS.map((opt) => {
          const active = props.placement === opt.id;
          return (
            <div
              key={opt.id}
              class={
                active
                  ? "flex flex-row items-start gap-2.5 px-3 py-2.5 rounded-[10px] bg-surface-hover border border-accent cursor-pointer"
                  : "flex flex-row items-start gap-2.5 px-3 py-2.5 rounded-[10px] bg-surface border border-border hover:bg-surface-hover cursor-pointer"
              }
              onClick={() => props.onSelectPlacement(opt.id)}
            >
              <div class="pt-0.5 shrink-0">
                <Icon
                  name={opt.icon}
                  size={15}
                  color={active ? "accent" : "foreground"}
                />
              </div>
              <div class="flex flex-col gap-1 min-w-0 flex-1">
                <div class="flex flex-row items-center gap-2">
                  <div class="text-xs font-semibold text-foreground">
                    {opt.title}
                  </div>
                  {opt.badge ? (
                    <div class="px-1.5 py-0.5 rounded-[5px] bg-surface border border-accent text-[9px] font-semibold text-accent whitespace-nowrap shrink-0">
                      {opt.badge}
                    </div>
                  ) : null}
                </div>
                <div class="text-[11px] text-muted leading-normal">{opt.desc}</div>
              </div>
            </div>
          );
        })}
      </div>

      <div class="flex flex-col gap-1.5 pt-1">
        <div class="text-[11px] font-medium text-muted">Footer icon position</div>
        <div class="flex flex-row items-center gap-2">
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

function LeaguesStep(props: {
  selected: readonly LeagueId[];
  onToggle: (league: LeagueId) => void;
}) {
  return (
    <div class="flex flex-col gap-2.5">
      <div class="flex flex-row items-center justify-between">
        <div class="text-[11px] text-muted">Select at least one league:</div>
        <div class="text-[11px] text-accent font-semibold whitespace-nowrap shrink-0">
          {`${props.selected.length} selected`}
        </div>
      </div>
      <div class="flex flex-col gap-1.5">
        {LEAGUES.map((league) => {
          const active = props.selected.includes(league.id);
          return (
            <div
              key={league.id}
              class={
                active
                  ? "flex flex-row items-center justify-between gap-2 px-3 py-2 rounded-[9px] bg-surface-hover border border-accent cursor-pointer"
                  : "flex flex-row items-center justify-between gap-2 px-3 py-2 rounded-[9px] bg-surface border border-border hover:bg-surface-hover cursor-pointer"
              }
              onClick={() => props.onToggle(league.id)}
            >
              <div class="flex flex-row items-center gap-2 min-w-0">
                <div class="w-[46px] text-xs font-semibold text-foreground shrink-0">
                  {league.label}
                </div>
                <div class="text-[11px] text-muted text-ellipsis whitespace-nowrap overflow-hidden">
                  {league.fullName}
                </div>
              </div>
              <Icon
                name={active ? "checkmark.circle" : "circle"}
                size={14}
                color={active ? "accent" : "muted"}
              />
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
      class="flex flex-row items-center justify-between gap-2 px-3 py-2 rounded-[9px] bg-surface border border-border hover:bg-surface-hover cursor-pointer"
      onClick={props.onToggle}
    >
      <div class="text-[11px] text-foreground">{props.label}</div>
      <Icon
        name={props.checked ? "checkmark.circle" : "circle"}
        size={14}
        color={props.checked ? "accent" : "muted"}
      />
    </div>
  );
}

const MAX_VISIBLE_TEAMS = 48;

function extractInputText(event: unknown): string {
  if (typeof event === "string") return event;
  if (event && typeof event === "object" && "value" in event) {
    const val = (event as { value?: unknown }).value;
    return typeof val === "string" ? val : "";
  }
  return "";
}

function getLeagueRoster(
  league: LeagueId,
  teamsByLeague: Partial<Record<LeagueId, TeamOption[]>>,
  favoriteTeams: readonly string[],
): TeamOption[] {
  const fetched = teamsByLeague[league];
  const base: TeamOption[] =
    fetched && fetched.length > 0
      ? [...fetched]
      : (POPULAR_TEAMS[league] ?? []).map((t) => ({
          league,
          abbr: t.abbr,
          name: t.name,
          fullName: t.name,
        }));
  const present = new Set(base.map((t) => teamKey(league, t.abbr)));
  const prefix = `${league}:`;
  for (const key of favoriteTeams) {
    if (!key.startsWith(prefix) || present.has(key)) continue;
    const abbr = key.slice(prefix.length);
    if (!abbr) continue;
    present.add(key);
    base.push({ league, abbr, name: abbr, fullName: abbr });
  }
  return base;
}

function TeamChipList(props: {
  league: LeagueId;
  roster: readonly TeamOption[];
  query: string;
  loading: boolean;
  failed: boolean;
  favoriteTeams: readonly string[];
  onRetry: () => void;
  onToggleTeam: (key: string) => void;
}) {
  const starredSet = buildFavoriteSet(props.favoriteTeams);
  const filtered = filterTeams(props.roster, props.query, starredSet);
  const visible = filtered.slice(0, MAX_VISIBLE_TEAMS);
  const hiddenCount = filtered.length - visible.length;

  if (visible.length === 0) {
    return (
      <div class="flex flex-col items-center gap-2 px-3 py-3 rounded-[9px] bg-surface border border-border">
        <div class="text-[11px] text-muted text-center">
          {props.loading
            ? "Loading teams…"
            : props.failed
              ? "Could not load full team directory."
              : `No teams match "${props.query.trim()}".`}
        </div>
        {props.failed ? (
          <div
            class="px-2.5 py-1 rounded-[6px] bg-surface-hover border border-border text-[10px] font-medium text-foreground cursor-pointer"
            onClick={props.onRetry}
          >
            Retry
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div class="flex flex-col gap-1.5">
      <div class="flex flex-row flex-wrap gap-1.5">
        {visible.map((team) => {
          const key = teamKey(props.league, team.abbr);
          const starred = starredSet.has(key);
          return (
            <div
              key={key}
              class={
                starred
                  ? "flex flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] bg-surface-hover border border-accent cursor-pointer"
                  : "flex flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] bg-surface border border-border hover:bg-surface-hover cursor-pointer"
              }
              onClick={() => props.onToggleTeam(key)}
            >
              <Icon
                name={starred ? "star.fill" : "star"}
                size={11}
                color={starred ? "warning" : "muted"}
              />
              <div class="text-[11px] font-medium text-foreground whitespace-nowrap">
                {team.name}
              </div>
            </div>
          );
        })}
      </div>
      {hiddenCount > 0 ? (
        <div class="text-[10px] text-muted px-0.5">
          {`Showing ${visible.length} of ${filtered.length} teams — search above to filter.`}
        </div>
      ) : null}
    </div>
  );
}

function AutoDismissPicker(props: {
  value: AutoDismissFinalMins;
  onChange: (mins: AutoDismissFinalMins) => void;
}) {
  const statusLabel = props.value === 0 ? "Off" : `After ${props.value} min`;
  return (
    <div class="flex flex-col gap-1.5 px-3 py-2 rounded-[9px] bg-surface border border-border">
      <div class="flex flex-row items-center justify-between gap-2">
        <div class="text-[11px] text-foreground">Auto-dismiss finished cards</div>
        <div class="text-[10px] font-semibold text-accent whitespace-nowrap shrink-0">
          {statusLabel}
        </div>
      </div>
      <div class="flex flex-row items-center gap-1">
        {AUTO_DISMISS_FINAL_OPTIONS.map((opt) => {
          const active = props.value === opt.mins;
          return (
            <div
              key={opt.mins}
              class={
                active
                  ? "flex-1 flex flex-row items-center justify-center py-1 rounded-[6px] bg-surface-hover border border-accent text-[10px] font-semibold text-foreground whitespace-nowrap cursor-pointer"
                  : "flex-1 flex flex-row items-center justify-center py-1 rounded-[6px] bg-surface border border-border text-[10px] text-muted hover:bg-surface-hover whitespace-nowrap cursor-pointer"
              }
              onClick={() => props.onChange(opt.mins)}
            >
              {opt.label}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TeamsStep(props: {
  leagues: readonly LeagueId[];
  activeLeague: LeagueId;
  query: string;
  teamsByLeague: Partial<Record<LeagueId, TeamOption[]>>;
  loadingTeams: readonly LeagueId[];
  teamErrors: readonly LeagueId[];
  favoriteTeams: readonly string[];
  autoPinFavorites: boolean;
  notifyFavorites: boolean;
  autoCycleLiveCard: boolean;
  autoDismissFinalMins: AutoDismissFinalMins;
  onSelectLeague: (league: LeagueId) => void;
  onRetryLeague: (league: LeagueId) => void;
  onQueryChange: (value: string) => void;
  onToggleTeam: (key: string) => void;
  onToggleAutoPin: () => void;
  onToggleNotify: () => void;
  onToggleAutoCycle: () => void;
  onChangeAutoDismiss: (mins: AutoDismissFinalMins) => void;
}) {
  const teamLeagues = props.leagues.filter((id) => LEAGUE_BY_ID[id].kind === "team");
  const currentLeague = teamLeagues.includes(props.activeLeague)
    ? props.activeLeague
    : teamLeagues[0];
  const roster = currentLeague
    ? getLeagueRoster(currentLeague, props.teamsByLeague, props.favoriteTeams)
    : [];
  const loading = currentLeague !== undefined && props.loadingTeams.includes(currentLeague);
  const failed = currentLeague !== undefined && props.teamErrors.includes(currentLeague);

  return (
    <div class="flex flex-col gap-3">
      <div class="flex flex-row items-center justify-between gap-2">
        <div class="text-[11px] text-muted">Star favorite teams (optional):</div>
        <div class="text-[11px] text-accent font-semibold whitespace-nowrap shrink-0">
          {`${props.favoriteTeams.length} starred`}
        </div>
      </div>

      {teamLeagues.length > 0 && currentLeague ? (
        <div class="flex flex-col gap-2">
          <div class="flex flex-row flex-wrap gap-1.5">
            {teamLeagues.map((id) => {
              const isCurrent = id === currentLeague;
              return (
                <div
                  key={id}
                  class={
                    isCurrent
                      ? "px-2.5 py-1 rounded-[7px] bg-surface-hover border border-accent text-[11px] font-semibold text-foreground whitespace-nowrap cursor-pointer"
                      : "px-2.5 py-1 rounded-[7px] bg-surface border border-border text-[11px] text-muted hover:bg-surface-hover whitespace-nowrap cursor-pointer"
                  }
                  onClick={() => props.onSelectLeague(id)}
                >
                  {LEAGUE_BY_ID[id].label}
                </div>
              );
            })}
          </div>

          <div class="flex flex-row items-center gap-1.5 px-2.5 py-1.5 rounded-[8px] bg-surface-hover border border-border">
            <TextInput
              value={props.query}
              placeholder={`Search ${LEAGUE_BY_ID[currentLeague].label} teams (${roster.length})…`}
              class="flex-1 text-xs text-foreground"
              onChange={(ev) => props.onQueryChange(extractInputText(ev))}
            />
            {props.query ? (
              <div
                class="flex flex-row items-center justify-center size-5 rounded-[5px] hover:bg-surface cursor-pointer shrink-0 opacity-75 hover:opacity-100"
                onClick={() => props.onQueryChange("")}
              >
                <Icon name="xmark" size={10} color="muted" />
              </div>
            ) : null}
          </div>

          <TeamChipList
            league={currentLeague}
            roster={roster}
            query={props.query}
            loading={loading}
            failed={failed}
            favoriteTeams={props.favoriteTeams}
            onRetry={() => props.onRetryLeague(currentLeague)}
            onToggleTeam={props.onToggleTeam}
          />
        </div>
      ) : (
        <div class="px-3 py-2.5 rounded-[9px] bg-surface border border-border text-[11px] text-muted">
          Event-based leagues selected — you can pin any live event directly from the scoreboard.
        </div>
      )}

      <div class="flex flex-col gap-1.5 pt-1">
        {teamLeagues.length > 0 ? (
          <ToggleRow
            label="Auto-pin live favorite games to footer card"
            checked={props.autoPinFavorites}
            onToggle={props.onToggleAutoPin}
          />
        ) : null}
        <ToggleRow
          label="Auto-cycle when 2+ live games are pinned"
          checked={props.autoCycleLiveCard}
          onToggle={props.onToggleAutoCycle}
        />
        <AutoDismissPicker
          value={props.autoDismissFinalMins}
          onChange={props.onChangeAutoDismiss}
        />
        {teamLeagues.length > 0 ? (
          <ToggleRow
            label="Notify on favorite game kickoff & final"
            checked={props.notifyFavorites}
            onToggle={props.onToggleNotify}
          />
        ) : null}
      </div>
    </div>
  );
}

export function OnboardingWizard(props: OnboardingProps, cx: ViewContext) {
  const [step, setStep] = cx.useState<number>(0);
  const [draft, setDraft] = cx.useState<EditableOnboardingPrefs>(() => ({
    placement: props.initialPrefs.placement,
    footerCorner: props.initialPrefs.footerCorner,
    leagues: [...props.initialPrefs.leagues],
    favoriteTeams: [...props.initialPrefs.favoriteTeams],
    autoPinFavorites: props.initialPrefs.autoPinFavorites,
    notifyFavorites: props.initialPrefs.notifyFavorites,
    autoCycleLiveCard: props.initialPrefs.autoCycleLiveCard,
    autoDismissFinalMins: props.initialPrefs.autoDismissFinalMins,
  }));
  const [teamTab, setTeamTab] = cx.useState<LeagueId>(
    () => props.initialPrefs.leagues[0] ?? "nfl",
  );
  const [teamQuery, setTeamQuery] = cx.useState<string>("");

  const canAdvance = step !== 1 || draft.leagues.length > 0;
  const isLast = step === 2;
  const meta = STEP_META[step];

  function selectTeamLeague(league: LeagueId): void {
    setTeamTab(league);
    setTeamQuery("");
    props.onLoadLeagueTeams(league, false);
  }

  function handleNext(): void {
    if (!canAdvance) return;
    if (isLast) {
      props.onFinish(draft);
      return;
    }
    const nextStep = step + 1;
    setStep(nextStep);
    if (nextStep === 2) {
      const firstTeamLeague = draft.leagues.find((id) => LEAGUE_BY_ID[id].kind === "team");
      if (firstTeamLeague) selectTeamLeague(firstTeamLeague);
    }
  }

  return (
    <div class="flex flex-col size-full bg-surface overflow-hidden">
      <div class="flex flex-col gap-2 px-4 py-3">
        <div class="flex flex-row items-center justify-between gap-2">
          <div class="flex flex-row items-center gap-2 min-w-0">
            <Icon name="sportscourt.fill" size={15} color="accent" />
            <div class="text-sm font-semibold text-foreground whitespace-nowrap">
              Live Sports Setup
            </div>
          </div>
          <div
            class="flex flex-row items-center justify-center size-6 rounded-[6px] hover:bg-surface-hover cursor-pointer opacity-75 hover:opacity-100 shrink-0"
            onClick={props.onCancel}
          >
            <Icon name="xmark" size={12} color="foreground" />
          </div>
        </div>
        <StepBar step={step} />
        <div class="text-[11px] text-muted">{meta.subtitle}</div>
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex-1 px-4 py-3 overflow-y-scroll">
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
            query={teamQuery}
            teamsByLeague={props.teamsByLeague}
            loadingTeams={props.loadingTeams}
            teamErrors={props.teamErrors}
            favoriteTeams={draft.favoriteTeams}
            autoPinFavorites={draft.autoPinFavorites}
            notifyFavorites={draft.notifyFavorites}
            autoCycleLiveCard={draft.autoCycleLiveCard}
            autoDismissFinalMins={draft.autoDismissFinalMins}
            onSelectLeague={selectTeamLeague}
            onRetryLeague={(league) => props.onLoadLeagueTeams(league, true)}
            onQueryChange={setTeamQuery}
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
            onToggleAutoCycle={() =>
              setDraft((d) => ({ ...d, autoCycleLiveCard: !d.autoCycleLiveCard }))
            }
            onChangeAutoDismiss={(autoDismissFinalMins) =>
              setDraft((d) => ({ ...d, autoDismissFinalMins }))
            }
          />
        )}
      </div>

      <div class="h-[1px] w-full bg-border" />

      <div class="flex flex-row items-center justify-between gap-2 px-4 py-3">
        {step > 0 ? (
          <div
            class="flex flex-row items-center gap-1 px-3 py-1.5 rounded-[8px] bg-surface border border-border hover:bg-surface-hover cursor-pointer text-xs font-medium text-foreground"
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            <Icon name="chevron.left" size={11} color="foreground" />
            <div>Back</div>
          </div>
        ) : (
          <div
            class="px-3 py-1.5 rounded-[8px] hover:bg-surface-hover cursor-pointer text-xs text-muted"
            onClick={props.onCancel}
          >
            Later
          </div>
        )}

        <div
          class={
            canAdvance
              ? "flex flex-row items-center gap-1 px-3.5 py-1.5 rounded-[8px] bg-accent text-xs font-semibold text-accent-foreground cursor-pointer hover:opacity-90"
              : "flex flex-row items-center gap-1 px-3.5 py-1.5 rounded-[8px] bg-surface border border-border text-xs text-muted opacity-50"
          }
          onClick={handleNext}
        >
          <div>{isLast ? "Finish Setup" : "Next"}</div>
          {!isLast ? <Icon name="chevron.right" size={11} color="accent-foreground" /> : null}
        </div>
      </div>
    </div>
  );
}
