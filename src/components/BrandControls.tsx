import { ImagePlus, Trash2 } from 'lucide-react';
import type { VideoStyle } from '../shared/types';
export function BrandControls({
  style,
  onChange,
  onChooseLogo,
}: {
  style: VideoStyle;
  onChange: (value: VideoStyle) => void;
  onChooseLogo: () => void;
}) {
  return (
    <div className="brand-controls">
      <label className="field-label">
        Video logo <span>PNG or JPEG</span>
      </label>
      <div className="logo-controls">
        {style.logo ? (
          <>
            <div className="logo-preview">
              <img src={style.logo} alt="Video brand logo" />
            </div>
            <button className="secondary compact" onClick={onChooseLogo}>
              Replace
            </button>
            <button
              className="icon-button"
              aria-label="Remove logo"
              onClick={() => onChange({ ...style, logo: undefined })}
            >
              <Trash2 size={15} />
            </button>
          </>
        ) : (
          <button className="logo-upload" onClick={onChooseLogo}>
            <ImagePlus size={19} />
            <span>
              Add your logo<small>Appears in every scene</small>
            </span>
          </button>
        )}
      </div>
      {style.logo && (
        <>
          <label className="field-label" htmlFor="logo-position">
            Logo position
          </label>
          <select
            id="logo-position"
            value={style.logoPosition || 'left'}
            onChange={(e) =>
              onChange({ ...style, logoPosition: e.target.value as 'left' | 'right' })
            }
          >
            <option value="left">Beside brand name</option>
            <option value="right">Top right</option>
          </select>
        </>
      )}
      <label className="field-label">
        Brand colors{' '}
        <button
          className="text-button"
          onClick={() => onChange({ ...style, background: undefined, textColor: undefined })}
        >
          Reset
        </button>
      </label>
      <div className="brand-color-row">
        <label>
          <input
            type="color"
            aria-label="Video background color"
            value={
              style.background ||
              (style.theme === 'paper'
                ? '#f0efe9'
                : style.theme === 'forest'
                  ? '#142d28'
                  : '#101713')
            }
            onChange={(e) => onChange({ ...style, background: e.target.value })}
          />
          <span>Background</span>
        </label>
        <label>
          <input
            type="color"
            aria-label="Video text color"
            value={style.textColor || (style.theme === 'paper' ? '#18251c' : '#f0f3ed')}
            onChange={(e) => onChange({ ...style, textColor: e.target.value })}
          />
          <span>Text</span>
        </label>
      </div>
    </div>
  );
}
