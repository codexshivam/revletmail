"use client"

import { useToast } from "@/hooks/use-toast"
import { Archive, CalendarClock, Send, Star, Trash2 } from "lucide-react"
import {
  Toast,
  ToastClose,
  ToastDescription,
  ToastProvider,
  ToastTitle,
  ToastViewport,
} from "@/components/ui/toast"

const mailIcons = { archive: Archive, trash: Trash2, send: Send, schedule: CalendarClock, star: Star }

export function Toaster() {
  const { toasts } = useToast()

  return (
    <ToastProvider duration={5000}>
      {toasts.map(function ({ id, title, description, action, mailMotion, undoWindow, ...props }) {
        const Icon = mailMotion ? mailIcons[mailMotion] : null
        return (
          <Toast
            key={id}
            {...props}
            onOpenChange={undoWindow ? undefined : props.onOpenChange}
            onSwipeStart={undoWindow ? event => event.preventDefault() : props.onSwipeStart}
            onSwipeMove={undoWindow ? event => event.preventDefault() : props.onSwipeMove}
            onSwipeEnd={undoWindow ? event => event.preventDefault() : props.onSwipeEnd}
          >
            {Icon && (
              <span aria-hidden="true" data-mail-motion={mailMotion}
                className="mail-action-feedback grid size-8 shrink-0 place-items-center rounded-md bg-primary-foreground/10 text-primary-foreground">
                <Icon className="size-4" />
              </span>
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              {title && <ToastTitle>{title}</ToastTitle>}
              {description && (
                <ToastDescription>{description}</ToastDescription>
              )}
            </div>
            {action && <div className="shrink-0">{action}</div>}
            {!undoWindow && <ToastClose />}
          </Toast>
        )
      })}
      <ToastViewport />
    </ToastProvider>
  )
}
