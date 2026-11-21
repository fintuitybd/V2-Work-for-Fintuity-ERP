export interface GuidedStep {
  label: string;
  done?: boolean;
}

export interface GuidedBannerCardProps {
  kicker: string;
  title: string;
  description: string;
  steps?: GuidedStep[];
  actionLabel?: string;
  onAction?: () => void;
}

export function GuidedBannerCard(_props: GuidedBannerCardProps) {
  return null;
}

export default GuidedBannerCard;
