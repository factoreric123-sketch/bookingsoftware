import { useId } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export default function BookingActivityChart({ data, peak }: {
  data: { day: string; bookings: number }[];
  peak: number;
}) {
  const fillId = useId();
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data}>
        <defs>
          <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--av-primary)" stopOpacity={0.29} />
            <stop offset="1" stopColor="var(--av-primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--av-border)" />
        <XAxis dataKey="day" axisLine={false} tickLine={false} fontSize={11} />
        <YAxis allowDecimals={false} tickCount={Math.min(peak + 1, 5)} width={32} axisLine={false} tickLine={false} fontSize={12} />
        <Tooltip />
        <Area type="monotone" dataKey="bookings" stroke="var(--av-primary)" strokeWidth={2.5} fill={`url(#${fillId})`} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}
