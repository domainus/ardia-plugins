import { Icon } from "ardia/widgets";

export function MenuActionRow(props: {
  label: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <div
      class="flex flex-row items-center gap-2 w-full px-2.5 py-1.5 rounded-[6px] hover:bg-surface-hover cursor-pointer"
      onClick={() => {
        if (!props.busy) props.onClick();
      }}
    >
      <Icon name="sparkles" size={13} color={props.busy ? "accent" : "foreground"} />
      <div class="text-xs font-medium text-foreground whitespace-nowrap">
        {props.busy ? "Renaming…" : props.label}
      </div>
    </div>
  );
}
