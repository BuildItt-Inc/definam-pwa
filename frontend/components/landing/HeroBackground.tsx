'use client';

/**
 * Hero background: a static deep ink→jade gradient with a contrast overlay.
 * The earlier animated glow blobs and node mesh were removed because they
 * distracted from the copy. No image asset. Sits behind hero content via
 * z-index; the section using it adds `relative z-10` to its own content.
 *
 * `overlay`: `'left'` (default) is the hero's own left-anchored gradient,
 * tuned for its left-text/right-phone layout. `'center'` is a flat, even
 * dark wash instead — for sections that reuse this same background but
 * have centered content, where a directional gradient would darken one
 * side more than the other for no reason tied to the actual layout.
 */
export default function HeroBackground({ overlay = 'left' }: { overlay?: 'left' | 'center' }) {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Base gradient: ink through a very dark jade, not flat navy */}
      <div
        className="absolute inset-0"
        style={{ background: 'linear-gradient(160deg, #0A0F1E 0%, #0D2818 58%, #0A0F1E 100%)' }}
      />

      {/* Contrast overlay — keeps copy readable. */}
      {overlay === 'left' ? (
        <div
          className="absolute inset-0"
          style={{ background: 'linear-gradient(90deg, rgba(10,15,30,0.75) 0%, rgba(10,15,30,0.35) 45%, transparent 75%)' }}
        />
      ) : (
        <div className="absolute inset-0 bg-[#0A0F1E]/55" />
      )}
    </div>
  );
}
