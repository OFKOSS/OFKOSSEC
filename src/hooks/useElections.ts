import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { isUuid, slugify } from "@/lib/slug";
import { useAuthStore } from "@/store/authStore";
import type { Candidate, Election, ElectionResultRow, ElectionSummary, Gender, Turnout } from "@/types";

const SKIP_STORAGE_PREFIX = "ofkossec.skippedElections";

/**
 * Skipped elections are remembered per signed-in student for the life of the
 * browser tab, so a skip is respected by the "next ballot" walk without ever
 * being counted as a vote. The student can still open a skipped election from
 * the ballot sheet at any time.
 */
function skipStorageKey(): string | null {
  const userId = useAuthStore.getState().session?.user.id;
  return userId ? `${SKIP_STORAGE_PREFIX}.${userId}` : null;
}

function readSkipped(): Set<string> {
  const key = skipStorageKey();
  if (!key) return new Set();
  try {
    const raw = window.sessionStorage.getItem(key);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function markElectionSkipped(electionId: string) {
  const key = skipStorageKey();
  if (!key) return;
  const skipped = readSkipped();
  skipped.add(electionId);
  try {
    window.sessionStorage.setItem(key, JSON.stringify([...skipped]));
  } catch {
    // Storage may be unavailable (private mode); skipping still works this view.
  }
}

/**
 * The gender rule from migration 017: an election open to one gender only is
 * closed to everyone else, and a voter with no gender on the register counts as
 * ineligible rather than as a wildcard. The database enforces the same rule when
 * a ballot is cast; this only stops such a ballot being offered in the first place.
 */
export function isGenderBlocked(
  election: Pick<Election, "eligible_gender">,
  gender: Gender | null,
): boolean {
  return election.eligible_gender !== "any" && gender !== election.eligible_gender;
}

/**
 * The house rule from migration 019, the same shape as the gender rule: an
 * election open to one house only is closed to everybody else, and a voter with
 * no house on the register counts as ineligible rather than as a wildcard.
 * `null` on the election means every house may vote.
 */
export function isHouseBlocked(
  election: Pick<Election, "eligible_house">,
  house: string | null,
): boolean {
  return Boolean(election.eligible_house) && election.eligible_house !== house;
}

/** All elections, with candidate counts and whether the current user has voted. */
export function useElections() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const [elections, setElections] = useState<ElectionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    // All three reads go out together. The receipt read does not depend on the
    // election list, so waiting for it afterwards added a whole extra round trip
    // to the home page's first data paint.
    const [electionsRes, candidatesRes, receiptsRes] = await Promise.all([
      supabase.from("elections").select("*").order("created_at", { ascending: false }),
      supabase.from("candidates").select("id, election_id"),
      // "Has this person voted" comes from the receipt table, not the ballot
      // box: a receipt says that a voter voted without saying for whom. An
      // officer can read every receipt, so the read stays scoped to the caller.
      userId
        ? supabase.from("ballot_receipts").select("election_id").eq("voter_id", userId)
        : Promise.resolve({ data: [] as Array<{ election_id: string }>, error: null }),
    ]);

    if (electionsRes.error) {
      setError(electionsRes.error.message);
      setLoading(false);
      return;
    }

    const counts = new Map<string, number>();
    for (const row of candidatesRes.data ?? []) {
      counts.set(row.election_id, (counts.get(row.election_id) ?? 0) + 1);
    }

    const voted = new Set((receiptsRes.data ?? []).map((row) => row.election_id as string));

    setElections(
      (electionsRes.data as Election[]).map((election) => ({
        ...election,
        candidateCount: counts.get(election.id) ?? 0,
        hasVoted: voted.has(election.id),
      })),
    );
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load, userId]);

  return { elections, loading, error, reload: load };
}

/**
 * Open elections the signed-in voter has not cast a ballot in yet, newest
 * first. Used to walk a student straight on to their next ballot.
 */
export async function fetchRemainingOpenElections(excludeId?: string): Promise<Election[]> {
  const userId = useAuthStore.getState().session?.user.id;

  // The register is read from the store, but this runs the moment a ballot is
  // cast — possibly before the profile has loaded. A profile that has not
  // arrived is not the same as a voter with no gender or house on the register:
  // assuming the latter marks every restricted ballot as blocked, leaves the
  // walk with nothing to offer and drops the student on the ballot sheet
  // instead of their next contest. So when the store has no profile, ask the
  // register directly.
  let gender = useAuthStore.getState().profile?.gender ?? null;
  let house = useAuthStore.getState().profile?.house ?? null;
  if (!useAuthStore.getState().profile && userId) {
    const { data, error } = await supabase
      .from("profiles")
      .select("gender, house")
      .eq("id", userId)
      .maybeSingle();
    if (error) {
      console.error("Could not load your gender and house for the next ballot", error.message);
    }
    gender = (data?.gender as Gender | null) ?? null;
    house = (data?.house as string | null) ?? null;
  }

  const [electionsRes, receiptsRes] = await Promise.all([
    supabase
      .from("elections")
      .select("*")
      .eq("status", "active")
      .order("created_at", { ascending: false }),
    userId
      ? supabase.from("ballot_receipts").select("election_id").eq("voter_id", userId)
      : Promise.resolve({ data: [] as Array<{ election_id: string }>, error: null }),
  ]);

  if (electionsRes.error) {
    console.error("Could not load open elections", electionsRes.error.message);
    return [];
  }

  const voted = new Set((receiptsRes.data ?? []).map((row) => row.election_id as string));
  const skipped = readSkipped();

  // Every open ballot this voter may still cast: not the one they are on, not
  // one they have already voted in, and not one closed to their gender or house.
  const openToMe = ((electionsRes.data ?? []) as Election[]).filter(
    (election) =>
      election.id !== excludeId &&
      !voted.has(election.id) &&
      !isGenderBlocked(election, gender) &&
      !isHouseBlocked(election, house),
  );

  // Ballots the voter has already passed over come last, but they are still
  // offered when nothing else is left. A skip means "not this one now", not
  // "never": treating it as a permanent exclusion let a few skips empty the
  // walk, so casting or skipping the next ballot dropped the student on the
  // ballot sheet with contests still unvoted.
  const notYetPassed = openToMe.filter((election) => !skipped.has(election.id));
  return notYetPassed.length > 0 ? notYetPassed : openToMe;
}

interface ElectionDetailState {
  election: Election | null;
  candidates: Candidate[];
  hasVoted: boolean;
  /** The caller's own pick, or null. A function rather than a read of votes,
   *  because a ballot is anonymous and only its owner may be told what it says. */
  myCandidateId: string | null;
  loading: boolean;
  error: string | null;
}

const EMPTY_DETAIL: ElectionDetailState = {
  election: null,
  candidates: [],
  hasVoted: false,
  myCandidateId: null,
  loading: true,
  error: null,
};

/**
 * Election URLs carry a readable slug, but links written before slugs existed
 * still carry an id, and both have to work. A slug is matched against the
 * election titles once and then treated exactly like an id.
 */
function useResolvedElectionId(param: string | undefined) {
  const [resolved, setResolved] = useState(() =>
    isUuid(param ?? "")
      ? { id: param, resolving: false }
      : { id: undefined as string | undefined, resolving: Boolean(param) },
  );

  useEffect(() => {
    if (!param) {
      setResolved({ id: undefined, resolving: false });
      return;
    }
    if (isUuid(param)) {
      setResolved({ id: param, resolving: false });
      return;
    }

    let active = true;
    setResolved({ id: undefined, resolving: true });

    void supabase
      .from("elections")
      .select("id, title")
      .then(({ data, error }) => {
        if (!active) return;
        if (error) console.error("Could not read the election in this link", error.message);
        const match = (data ?? []).find((row) => slugify(String(row.title)) === param);
        setResolved({ id: (match?.id as string | undefined) ?? undefined, resolving: false });
      });

    return () => {
      active = false;
    };
  }, [param]);

  return resolved;
}

/** A single election plus its candidates and the caller's ballot state. */
export function useElectionDetail(electionId: string | undefined) {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const { id: resolvedId, resolving } = useResolvedElectionId(electionId);
  const [state, setState] = useState<ElectionDetailState>(EMPTY_DETAIL);

  const load = useCallback(async () => {
    // While a slug is still being matched, there is no id to read yet — stay loading
    // rather than flashing "missing election" at a perfectly good URL.
    if (resolving) return;

    if (!resolvedId) {
      setState({ ...EMPTY_DETAIL, loading: false, error: "Missing election" });
      return;
    }

    setState((prev) => ({ ...prev, loading: true, error: null }));

    // A receipt is what tells us this voter has already voted. Filtering by
    // voter keeps an officer previewing a ballot from reading as "voted".
    const receiptPromise = userId
      ? supabase
          .from("ballot_receipts")
          .select("election_id")
          .eq("election_id", resolvedId)
          .eq("voter_id", userId)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null } as { data: null; error: null });

    // Separate from the receipt: the receipt says a ballot exists, this says
    // what it holds — and it only ever answers for the caller.
    const ballotPromise = userId
      ? supabase.rpc("get_my_ballot", { p_election_id: resolvedId })
      : Promise.resolve({ data: null, error: null });

    const [electionRes, candidatesRes, receiptRes, ballotRes] = await Promise.all([
      supabase.from("elections").select("*").eq("id", resolvedId).maybeSingle(),
      supabase.from("candidates").select("*").eq("election_id", resolvedId).order("sort_order"),
      receiptPromise,
      ballotPromise,
    ]);

    if (electionRes.error) {
      setState({
        ...EMPTY_DETAIL,
        loading: false,
        error: electionRes.error.message,
      });
      return;
    }

    if (ballotRes.error) {
      console.error("Could not load your ballot", ballotRes.error.message);
    }

    setState({
      election: (electionRes.data as Election) ?? null,
      candidates: (candidatesRes.data as Candidate[]) ?? [],
      hasVoted: Boolean(receiptRes.data),
      myCandidateId: (ballotRes.data as string | null) ?? null,
      loading: false,
      error: null,
    });
  }, [resolvedId, resolving, userId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { ...state, reload: load };
}

/** Published tally for an election (RPC enforces the publish gate). */
export function useResults(electionId: string | undefined) {
  const { id: resolvedId, resolving } = useResolvedElectionId(electionId);
  const [rows, setRows] = useState<ElectionResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (resolving) return;

    if (!resolvedId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);

    const { data, error: rpcError } = await supabase.rpc("get_election_results", {
      p_election_id: resolvedId,
    });

    if (rpcError) {
      setError(rpcError.message);
      setRows([]);
    } else {
      setRows((data as ElectionResultRow[]) ?? []);
    }
    setLoading(false);
  }, [resolvedId, resolving]);

  useEffect(() => {
    void load();
  }, [load]);

  return { rows, loading, error, reload: load };
}

/**
 * Elections whose results are published, newest first. Drives the "next
 * published result" step on the results screen.
 */
export function usePublishedElections() {
  const [elections, setElections] = useState<Election[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from("elections")
      .select("*")
      .eq("results_public", true)
      .order("created_at", { ascending: false });
    if (error) {
      console.error("Could not load published results", error.message);
      setElections([]);
      return;
    }
    setElections((data as Election[]) ?? []);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { elections, reload: load };
}

/**
 * The election to step on to from a published result. The walk cycles through
 * every published tally and comes back round to the newest, so a student can
 * visit all of them without ever leaving the results screen. When the election
 * in view is not itself published, the walk begins at the newest one; a lone
 * published result has nowhere to go.
 */
export function nextPublishedElection(
  published: Election[],
  currentId: string | undefined,
): Election | null {
  if (published.length === 0) return null;
  const index = published.findIndex((entry) => entry.id === currentId);
  if (index === -1) return published[0] ?? null;
  if (published.length === 1) return null;
  return published[(index + 1) % published.length] ?? null;
}

/** Turnout figures for an election (admin only). */
export function useTurnout(electionId: string | undefined, enabled: boolean) {
  const [turnout, setTurnout] = useState<Turnout | null>(null);

  const load = useCallback(async () => {
    if (!electionId || !enabled) return;
    const { data, error } = await supabase.rpc("get_election_turnout", {
      p_election_id: electionId,
    });
    if (error) {
      console.error("Could not load turnout", error.message);
      return;
    }
    const row = Array.isArray(data) ? data[0] : null;
    setTurnout(row ? { voted: Number(row.voted), eligible: Number(row.eligible) } : null);
  }, [electionId, enabled]);

  useEffect(() => {
    void load();
  }, [load]);

  return { turnout, reload: load };
}

export interface VotingHistoryItem {
  election: Election;
  createdAt: string;
  /** True while this ballot can still be replaced: the election is open and we
   *  still hold a pointer to the ballot. Ballots cast before change-my-vote
   *  existed have no pointer, so those stay final. */
  canChange: boolean;
}

/** Elections the signed-in user has already voted in. */
export function useVotingHistory() {
  const userId = useAuthStore((state) => state.session?.user.id ?? null);
  const [items, setItems] = useState<VotingHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);

    if (!userId) {
      setItems([]);
      setLoading(false);
      return;
    }

    // History comes from the receipts: the ballots themselves are anonymous and
    // carry no voter. Two queries rather than a PostgREST embed, because the
    // schema uses logical foreign keys, so there is no relationship to follow.
    const { data: receipts, error } = await supabase
      .from("ballot_receipts")
      .select("election_id, created_at")
      .eq("voter_id", userId)
      .order("created_at", { ascending: false });

    if (error || !receipts || receipts.length === 0) {
      if (error) console.error("Could not load voting history", error.message);
      setItems([]);
      setLoading(false);
      return;
    }

    const ids = receipts.map((receipt) => receipt.election_id);
    const [electionsRes, pointersRes] = await Promise.all([
      supabase.from("elections").select("*").in("id", ids),
      // Only the ballot's owner may read a pointer, and the table is wiped when
      // an election closes — so this list is exactly "ballots I can still change".
      supabase.from("ballot_pointers").select("election_id").eq("voter_id", userId),
    ]);

    if (electionsRes.error) {
      console.error("Could not load voted elections", electionsRes.error.message);
      setItems([]);
      setLoading(false);
      return;
    }

    if (pointersRes.error) {
      console.error("Could not load changeable ballots", pointersRes.error.message);
    }

    const changeable = new Set((pointersRes.data ?? []).map((row) => row.election_id as string));
    const byId = new Map((electionsRes.data as Election[]).map((election) => [election.id, election]));
    setItems(
      receipts
        .map((receipt) => {
          const election = byId.get(receipt.election_id);
          return election
            ? {
                election,
                createdAt: receipt.created_at as string,
                canChange: election.status === "active" && changeable.has(election.id),
              }
            : null;
        })
        .filter((item): item is VotingHistoryItem => item !== null),
    );
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  return { items, loading, reload: load };
}
