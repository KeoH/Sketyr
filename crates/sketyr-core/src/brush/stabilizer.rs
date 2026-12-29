use super::params::PointerKind;

/// Raw normalized input sample arriving from Pointer Events (or tests).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct StrokeInput {
    pub x: f32,
    pub y: f32,
    pub pressure: f32,
    pub tilt_x: f32,
    pub tilt_y: f32,
    pub timestamp_ms: f64,
    pub pointer_kind: PointerKind,
}

impl StrokeInput {
    pub fn sanitized(mut self) -> Self {
        self.x = if self.x.is_finite() { self.x } else { 0.0 };
        self.y = if self.y.is_finite() { self.y } else { 0.0 };
        self.pressure = if self.pressure.is_finite() {
            self.pressure.clamp(0.0, 1.0)
        } else {
            0.5
        };
        self.tilt_x = if self.tilt_x.is_finite() {
            self.tilt_x.clamp(-1.0, 1.0)
        } else {
            0.0
        };
        self.tilt_y = if self.tilt_y.is_finite() {
            self.tilt_y.clamp(-1.0, 1.0)
        } else {
            0.0
        };
        if !self.timestamp_ms.is_finite() {
            self.timestamp_ms = 0.0;
        }
        self
    }
}

/// Lazy-mouse string deadzone + weighted EMA smoother for responsive yet steady strokes.
#[derive(Debug, Clone)]
pub struct StrokeStabilizer {
    strength: f32,
    current: StrokeInput,
    last_raw: StrokeInput,
}

impl StrokeStabilizer {
    pub fn new(strength: f32, initial: StrokeInput) -> Self {
        let clamped = if strength.is_finite() {
            strength.clamp(0.0, 1.0)
        } else {
            0.0
        };
        let clean = initial.sanitized();
        Self {
            strength: clamped,
            current: clean,
            last_raw: clean,
        }
    }

    pub fn last_raw(&self) -> StrokeInput {
        self.last_raw
    }

    pub fn push(&mut self, raw: StrokeInput) -> Option<StrokeInput> {
        let sample = raw.sanitized();
        self.last_raw = sample;

        if self.strength <= 0.001 {
            self.current = sample;
            return Some(sample);
        }

        let dx = sample.x - self.current.x;
        let dy = sample.y - self.current.y;
        let dist = (dx * dx + dy * dy).sqrt();
        let string_radius = self.strength * 14.0;

        if dist <= string_radius {
            return None;
        }

        // Pull target sits one string-length behind the cursor.
        let pull_ratio = (dist - string_radius) / dist;
        let target_x = self.current.x + dx * pull_ratio;
        let target_y = self.current.y + dy * pull_ratio;

        let alpha = (1.0 - self.strength * 0.82).clamp(0.15, 1.0);
        let next_x = self.current.x + (target_x - self.current.x) * alpha;
        let next_y = self.current.y + (target_y - self.current.y) * alpha;

        let move_dx = next_x - self.current.x;
        let move_dy = next_y - self.current.y;
        if move_dx * move_dx + move_dy * move_dy < 0.05 * 0.05 {
            return None;
        }

        let param_alpha = (alpha * 1.25).clamp(0.25, 1.0);
        self.current = StrokeInput {
            x: next_x,
            y: next_y,
            pressure: self.current.pressure + (sample.pressure - self.current.pressure) * param_alpha,
            tilt_x: self.current.tilt_x + (sample.tilt_x - self.current.tilt_x) * param_alpha,
            tilt_y: self.current.tilt_y + (sample.tilt_y - self.current.tilt_y) * param_alpha,
            timestamp_ms: sample.timestamp_ms,
            pointer_kind: sample.pointer_kind,
        };

        Some(self.current)
    }

    /// Smoothly catches up to the final raw pointer position when lifting the pen/mouse.
    pub fn flush(&mut self) -> Vec<StrokeInput> {
        if self.strength <= 0.001 {
            return Vec::new();
        }
        let dx = self.last_raw.x - self.current.x;
        let dy = self.last_raw.y - self.current.y;
        let dist = (dx * dx + dy * dy).sqrt();
        if dist <= 0.25 {
            return Vec::new();
        }

        let steps = (dist / 8.0).ceil().clamp(1.0, 3.0) as usize;
        let start = self.current;
        let end = self.last_raw;
        let mut out = Vec::with_capacity(steps);

        for i in 1..=steps {
            let t = i as f32 / steps as f32;
            let point = StrokeInput {
                x: start.x + (end.x - start.x) * t,
                y: start.y + (end.y - start.y) * t,
                pressure: start.pressure + (end.pressure - start.pressure) * t,
                tilt_x: start.tilt_x + (end.tilt_x - start.tilt_x) * t,
                tilt_y: start.tilt_y + (end.tilt_y - start.tilt_y) * t,
                timestamp_ms: start.timestamp_ms
                    + (end.timestamp_ms - start.timestamp_ms) * (t as f64),
                pointer_kind: end.pointer_kind,
            };
            self.current = point;
            out.push(point);
        }

        out
    }
}
