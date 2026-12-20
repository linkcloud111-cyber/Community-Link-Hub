import { Linkedin } from "lucide-react";
import {
  SiWhatsapp,
  SiTelegram,
  SiYoutube,
  SiInstagram,
  SiFacebook,
  SiX,
  SiReddit,
  SiGithub,
} from "react-icons/si";
import { getBalancedSocialGridClass } from "@/lib/contact-utils";
import {
  resolveOfficialChannels,
  type OfficialChannelKey,
} from "@/lib/social-channels";
import type { SiteSettings } from "@/lib/types";

const CHANNEL_ICONS: Record<OfficialChannelKey, React.ComponentType<{ className?: string }>> = {
  whatsapp: SiWhatsapp,
  telegram: SiTelegram,
  youtube: SiYoutube,
  instagram: SiInstagram,
  facebook: SiFacebook,
  linkedin: Linkedin,
  twitter: SiX,
  reddit: SiReddit,
  github: SiGithub,
};

export interface OfficialChannelsBlockProps {
  settings?: Partial<SiteSettings> | null;
  heading?: string;
  showLabels?: boolean;
  variant?: "footer" | "card" | "preview";
  className?: string;
}

/**
 * Single reusable Official Channels component shared across Footer, Contact, About,
 * and Webmaster Settings live preview. Renders nothing when master switch is off or
 * no channel has both its toggle enabled and a valid https:// platform URL.
 */
export function OfficialChannelsBlock({
  settings,
  heading = "Official Channels",
  showLabels = false,
  variant = "footer",
  className = "",
}: OfficialChannelsBlockProps) {
  const channels = resolveOfficialChannels(settings);
  if (channels.length === 0) {
    return null;
  }

  const gridColsClass = getBalancedSocialGridClass(channels.length);

  if (variant === "card") {
    return (
      <section
        aria-label={heading}
        className={`bg-card border border-border/80 rounded-2xl p-5 shadow-sm space-y-3 ${className}`}
      >
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          {heading}
        </p>
        <div className="flex flex-wrap gap-2.5">
          {channels.map((ch) => {
            const Icon = CHANNEL_ICONS[ch.key];
            return (
              <a
                key={ch.key}
                href={ch.url}
                target="_blank"
                rel="noopener noreferrer"
                title={ch.label}
                aria-label={ch.label}
                className={`inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] rounded-xl bg-background border border-border text-xs font-semibold text-muted-foreground ${ch.hoverClass} hover:border-primary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{ch.label}</span>
              </a>
            );
          })}
        </div>
      </section>
    );
  }

  return (
    <div className={className} aria-label={heading}>
      {heading && (
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
          {heading}
        </p>
      )}
      <div
        className={
          showLabels
            ? "flex flex-wrap gap-2"
            : `inline-grid ${gridColsClass} gap-2 w-fit`
        }
      >
        {channels.map((ch) => {
          const Icon = CHANNEL_ICONS[ch.key];
          return (
            <a
              key={ch.key}
              href={ch.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`${
                showLabels ? "inline-flex items-center gap-1.5 px-3 h-9" : "w-9 h-9 flex items-center justify-center"
              } rounded-lg bg-background border border-border text-muted-foreground ${ch.hoverClass} hover:border-primary/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring text-xs font-medium`}
              title={ch.label}
              aria-label={ch.label}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {showLabels && <span>{ch.label}</span>}
            </a>
          );
        })}
      </div>
    </div>
  );
}
