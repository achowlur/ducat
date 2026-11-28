"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setSavingsGoalHidden } from "../../app/insights/actions";
import { ACTION_DID_NOT_COMPLETE } from "../../lib/ui/boundaryCopy";
import { CONTROL } from "../ui/headings";

/**
 * Hide a savings goal, or show a hidden one again. A hidden goal stays
 * declared (Setting goals.savings, its `hidden` field) and is drawn nowhere;
 * the Goals section names it on one quiet line with the way back. A refusal
 * is said beside the control, in the action's own words.
 */
function useGoalVisibility() {
  const router = useRouter();
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (id: string, hidden: boolean) => {
    setFailure(null);
    startTransition(async () => {
      try {
        const result = await setSavingsGoalHidden({ id, hidden });
        if (!result.ok) {
          setFailure(result.message);
          return;
        }
        router.refresh();
      } catch {
        setFailure(ACTION_DID_NOT_COMPLETE);
      }
    });
  };
  return { failure, pending, set };
}

export function HideGoalButton({ id, name }: { id: string; name: string }) {
  const { failure, pending, set } = useGoalVisibility();
  return (
    <div className="flex flex-wrap items-center gap-2 pt-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => set(id, true)}
        aria-label={`Hide the ${name} goal`}
        className={`${CONTROL} tap44 border-rule text-faint hover:border-acc hover:text-acc`}
      >
        Hide goal
      </button>
      {failure !== null && <span className="text-[0.78rem] text-warn-ink">{failure}</span>}
    </div>
  );
}

export function HiddenGoals({ goals }: { goals: readonly { id: string; name: string }[] }) {
  const { failure, pending, set } = useGoalVisibility();
  if (goals.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 text-[0.78rem] text-faint">
      <span>
        {goals.length === 1 ? "1 goal hidden:" : `${goals.length} goals hidden:`}
      </span>
      {goals.map((g) => (
        <button
          key={g.id}
          type="button"
          disabled={pending}
          onClick={() => set(g.id, false)}
          aria-label={`Show the ${g.name} goal`}
          className={`${CONTROL} tap44 border-rule text-acc hover:border-acc`}
        >
          Show {g.name}
        </button>
      ))}
      {failure !== null && <span className="text-warn-ink">{failure}</span>}
    </div>
  );
}
