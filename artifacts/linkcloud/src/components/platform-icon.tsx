import React from "react";
import { getPlatformVisual, MONOCHROME_BLACK_HEX } from "@/lib/taxonomy-visuals";

interface PlatformIconProps {
  platform: string;
  className?: string;
  color?: string;
  icon?: string;
  style?: React.CSSProperties;
}

export function PlatformIcon({ platform, className = "", color, icon, style }: PlatformIconProps) {
  const visual = getPlatformVisual(platform, color, icon);
  const IconComp = visual.IconComponent;
  const hasTextColor = /\btext-/.test(className);
  const isMonochromeBlack = visual.color.toLowerCase() === MONOCHROME_BLACK_HEX;
  const resolvedClass = !hasTextColor && isMonochromeBlack && !style?.color
    ? `${className} text-foreground`.trim()
    : className;
  const mergedStyle = hasTextColor || (isMonochromeBlack && !style?.color)
    ? style
    : { color: visual.color, ...style };
  return <IconComp className={resolvedClass} style={mergedStyle} />;
}

export default PlatformIcon;
