/* One point of a `TimelineVertical`. The parent formats the dates, the component only draws. */
export interface TimelinePoint {
  key: string
  /* The bold line: usually the date. */
  title: string
  /* Small uppercase caption above the title ("Queued", "Today"). */
  caption?: string
  note?: string
  /* Hollow dot for what has not happened yet and for today. */
  hollow?: boolean
  entries?: { icon: string, label: string, context?: string }[]
}
