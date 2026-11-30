import { cn } from "@/lib/cn";

/** Um balão de conversa. `grande`: a letra da conversa da própria pessoa cuidada. */
export function Balao({ souEu, autor, texto, grande, urgente }: { souEu: boolean; autor: string; texto: string; grande?: boolean; urgente?: boolean }) {
  return (
    <div className={cn("flex flex-col gap-0.5", souEu ? "items-end" : "items-start")}>
      <span className={cn("text-subtle", grande ? "text-sm" : "text-xs")}>{autor}</span>
      <p
        className={cn(
          "max-w-[85%] whitespace-pre-wrap rounded-2xl",
          grande ? "px-4 py-3 text-xl leading-snug" : "px-3 py-2 text-sm",
          souEu ? "bg-primary text-white" : urgente ? "border-2 border-danger bg-danger/10 text-ink" : "bg-panel text-ink",
        )}
      >
        {texto}
      </p>
    </div>
  );
}
