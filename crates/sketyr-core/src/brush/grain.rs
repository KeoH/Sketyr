/// Built-in procedural world-space paper grains `(id, display_label)`.
pub const BUILTIN_GRAINS: &[(&str, &str)] = &[
    ("tooth_paper_fine", "Papel grano fino"),
    ("tooth_paper_rough", "Papel grano grueso"),
    ("charcoal_canvas", "Lienzo / carboncillo"),
    ("halftone_noise", "Ruido tramado"),
];

#[inline]
fn hash21(ix: i32, iy: i32, seed: u32) -> f32 {
    let mut n = (ix as u32).wrapping_mul(374_761_393)
        ^ (iy as u32).wrapping_mul(668_265_263)
        ^ seed.wrapping_mul(1_442_695_041);
    n = (n ^ (n >> 13)).wrapping_mul(1_274_126_177);
    n ^= n >> 16;
    (n as f32) / (u32::MAX as f32)
}

#[inline]
fn smoothstep01(t: f32) -> f32 {
    t * t * (3.0 - 2.0 * t)
}

#[inline]
fn value_noise(x: f32, y: f32, seed: u32) -> f32 {
    let fx = x.floor();
    let fy = y.floor();
    let ix = fx as i32;
    let iy = fy as i32;
    let u = smoothstep01(x - fx);
    let v = smoothstep01(y - fy);

    let a = hash21(ix, iy, seed);
    let b = hash21(ix + 1, iy, seed);
    let c = hash21(ix, iy + 1, seed);
    let d = hash21(ix + 1, iy + 1, seed);

    let ab = a + (b - a) * u;
    let cd = c + (d - c) * u;
    ab + (cd - ab) * v
}

/// Samples a deterministic procedural grain strictly in world coordinates.
/// Returns a value in `[0.0, 1.0]`.
pub fn sample_grain(builtin_id: &str, world_x: f32, world_y: f32, scale: f32) -> f32 {
    let inv_scale = 1.0 / scale.clamp(0.1, 8.0);
    let x = world_x * inv_scale;
    let y = world_y * inv_scale;

    let raw = match builtin_id {
        "tooth_paper_rough" => {
            let n1 = value_noise(x * 0.14, y * 0.14, 11);
            let n2 = value_noise(x * 0.36 + 7.3, y * 0.36 + 2.9, 23);
            let n3 = value_noise(x * 0.85 + 19.1, y * 0.85 + 13.7, 37);
            n1 * 0.45 + n2 * 0.35 + n3 * 0.20
        }
        "charcoal_canvas" => {
            let weave_x = (x * 0.65).sin() * 0.5 + 0.5;
            let weave_y = (y * 0.65).sin() * 0.5 + 0.5;
            let weave = weave_x * 0.4 + weave_y * 0.4;
            let tooth = value_noise(x * 0.42, y * 0.42, 53);
            weave * 0.55 + tooth * 0.45
        }
        "halftone_noise" => {
            let sx = (x * 0.45).sin();
            let cy = (y * 0.45).cos();
            let dots = ((sx * cy) * 0.5 + 0.5).powf(0.8);
            let jitter = value_noise(x * 0.75, y * 0.75, 71);
            dots * 0.68 + jitter * 0.32
        }
        // Default: "tooth_paper_fine"
        _ => {
            let n1 = value_noise(x * 0.32, y * 0.32, 3);
            let n2 = value_noise(x * 0.78 + 11.4, y * 0.78 + 5.7, 17);
            n1 * 0.58 + n2 * 0.42
        }
    };

    raw.clamp(0.0, 1.0)
}
