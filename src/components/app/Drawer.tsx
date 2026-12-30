import type { ReactNode } from "react";
import * as Primitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";

/** Painel lateral para formulários. No celular, sobe de baixo. */
export function Drawer({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; children: ReactNode }) {
  return (
    <Primitive.Root open={open} onOpenChange={onOpenChange}>
      <Primitive.Portal>
        <Primitive.Overlay className="scrim" />
        <Primitive.Content className="drawer" aria-describedby={undefined}>
          <div className="mb-6 flex items-center justify-between">
            <Primitive.Title className="text-lg font-medium">{title}</Primitive.Title>
            <Primitive.Close className="press grid size-9 place-items-center rounded-full text-muted-foreground" aria-label="Fechar"><X className="size-4" /></Primitive.Close>
          </div>
          {children}
        </Primitive.Content>
      </Primitive.Portal>
    </Primitive.Root>
  );
}
