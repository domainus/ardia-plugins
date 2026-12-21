import { Icon } from "ardia/widgets";

export function MenuActionRow(props: {
  label: string;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <div class="w-full mb-1.5 p-1 rounded-[12px] bg-background border border-border shadow-xl">
      <div
        class="flex flex-row items-center gap-2.5 w-full px-2.5 py-1.5 rounded-[8px] hover:bg-surface-hover cursor-pointer"
        onClick={() => {
          if (!props.busy) props.onClick();
        }}
      >
        <Icon name="sparkles" size={14} color={props.busy ? "accent" : "foreground"} />
        <div class="text-[13px] font-medium text-foreground whitespace-nowrap">
          {props.busy ? "Renaming…" : props.label}
        </div>
      </div>
    </div>
  );
}
