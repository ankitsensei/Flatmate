import Svg, { Path, Rect } from 'react-native-svg';

/**
 * FlatMate's brand mark: one roof over two rounded flatmates.
 *
 * The geometry is shared with `scripts/generate-logo.py`, which renders the
 * launcher icon, adaptive layers, splash and favicon. Keep the two in sync if
 * the mark changes.
 */
export function LogoMark({
  size = 48,
  color = '#F7A5A5',
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024" fill="none">
      <Path
        d="M180 490 L512 194 L844 490"
        stroke={color}
        strokeWidth={84}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Rect x={312} y={590} width={172} height={250} rx={86} fill={color} />
      <Rect x={528} y={590} width={172} height={250} rx={86} fill={color} />
    </Svg>
  );
}
