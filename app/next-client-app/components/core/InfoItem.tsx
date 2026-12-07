import { cn } from "@/lib/utils";

interface InfoItemProps extends Omit<
  React.HTMLProps<HTMLHeadingElement>,
  "value"
> {
  label: string;
  value: React.ReactNode;
}

export const InfoItem: React.FC<InfoItemProps> = ({
  label,
  value,
  className,
  ...rest
}) => (
  <h3 className={cn("text-muted-foreground", className)} {...rest}>
    {label}: <span className="text-foreground">{value}</span>
  </h3>
);
