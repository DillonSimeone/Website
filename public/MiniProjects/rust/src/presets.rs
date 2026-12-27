#[derive(Debug, Clone, Copy)]
pub struct SingularityParams {
    pub inner_color: [f32; 4],
    pub outer_color: [f32; 4],
    pub accent_color: [f32; 4],
    pub bg_tint: [f32; 4],
    pub disk_tilt_x: f32,
    pub disk_tilt_z: f32,
    pub lensing_strength: f32,
    pub disk_turbulence: f32,
    pub ring_sharpness: f32,
    pub jet_intensity: f32,
    pub particle_speed: f32,
    pub swirl_rate: f32,
    pub particle_size: f32,
    pub disk_density: f32,
}

impl SingularityParams {
    pub fn lerp(self, other: Self, t_in: f32) -> Self {
        let t = t_in.clamp(0.0, 1.0);
        let s = t * t * (3.0 - 2.0 * t);
        Self {
            inner_color: lerp4(self.inner_color, other.inner_color, s),
            outer_color: lerp4(self.outer_color, other.outer_color, s),
            accent_color: lerp4(self.accent_color, other.accent_color, s),
            bg_tint: lerp4(self.bg_tint, other.bg_tint, s),
            disk_tilt_x: lerp1(self.disk_tilt_x, other.disk_tilt_x, s),
            disk_tilt_z: lerp1(self.disk_tilt_z, other.disk_tilt_z, s),
            lensing_strength: lerp1(self.lensing_strength, other.lensing_strength, s),
            disk_turbulence: lerp1(self.disk_turbulence, other.disk_turbulence, s),
            ring_sharpness: lerp1(self.ring_sharpness, other.ring_sharpness, s),
            jet_intensity: lerp1(self.jet_intensity, other.jet_intensity, s),
            particle_speed: lerp1(self.particle_speed, other.particle_speed, s),
            swirl_rate: lerp1(self.swirl_rate, other.swirl_rate, s),
            particle_size: lerp1(self.particle_size, other.particle_size, s),
            disk_density: lerp1(self.disk_density, other.disk_density, s),
        }
    }
}

fn lerp1(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

fn lerp4(a: [f32; 4], b: [f32; 4], t: f32) -> [f32; 4] {
    [
        lerp1(a[0], b[0], t),
        lerp1(a[1], b[1], t),
        lerp1(a[2], b[2], t),
        lerp1(a[3], b[3], t),
    ]
}

pub struct SingularityPreset {
    pub name: &'static str,
    pub params: SingularityParams,
}

pub const PRESETS: [SingularityPreset; 10] = [
    SingularityPreset {
        name: "1. Gargantua Gold",
        params: SingularityParams {
            inner_color: [1.45, 0.92, 0.56, 1.0],
            outer_color: [1.18, 0.36, 0.10, 1.0],
            accent_color: [0.85, 0.96, 1.45, 1.0],
            bg_tint: [0.04, 0.07, 0.16, 1.0],
            disk_tilt_x: 0.22,
            disk_tilt_z: 0.16,
            lensing_strength: 0.36,
            disk_turbulence: 1.25,
            ring_sharpness: 34.0,
            jet_intensity: 0.0,
            particle_speed: 1.0,
            swirl_rate: 1.35,
            particle_size: 1.0,
            disk_density: 1.0,
        },
    },
    SingularityPreset {
        name: "2. Blue Hypergiant",
        params: SingularityParams {
            inner_color: [1.20, 1.45, 1.85, 1.0],
            outer_color: [0.14, 0.48, 1.35, 1.0],
            accent_color: [0.95, 1.25, 1.75, 1.0],
            bg_tint: [0.02, 0.08, 0.22, 1.0],
            disk_tilt_x: 0.30,
            disk_tilt_z: -0.18,
            lensing_strength: 0.40,
            disk_turbulence: 1.55,
            ring_sharpness: 38.0,
            jet_intensity: 0.28,
            particle_speed: 1.25,
            swirl_rate: 1.65,
            particle_size: 0.95,
            disk_density: 1.1,
        },
    },
    SingularityPreset {
        name: "3. Crimson Magnetar",
        params: SingularityParams {
            inner_color: [1.65, 0.42, 0.26, 1.0],
            outer_color: [0.92, 0.08, 0.22, 1.0],
            accent_color: [1.55, 0.72, 0.45, 1.0],
            bg_tint: [0.14, 0.02, 0.06, 1.0],
            disk_tilt_x: 0.16,
            disk_tilt_z: 0.26,
            lensing_strength: 0.42,
            disk_turbulence: 1.85,
            ring_sharpness: 28.0,
            jet_intensity: 0.22,
            particle_speed: 1.35,
            swirl_rate: 1.85,
            particle_size: 1.15,
            disk_density: 1.15,
        },
    },
    SingularityPreset {
        name: "4. Eventide Violet",
        params: SingularityParams {
            inner_color: [1.32, 0.78, 1.65, 1.0],
            outer_color: [0.54, 0.14, 0.98, 1.0],
            accent_color: [0.72, 1.05, 1.60, 1.0],
            bg_tint: [0.08, 0.03, 0.18, 1.0],
            disk_tilt_x: 0.28,
            disk_tilt_z: -0.10,
            lensing_strength: 0.38,
            disk_turbulence: 1.15,
            ring_sharpness: 32.0,
            jet_intensity: 0.48,
            particle_speed: 0.95,
            swirl_rate: 1.25,
            particle_size: 1.05,
            disk_density: 0.95,
        },
    },
    SingularityPreset {
        name: "5. Emerald Quasar",
        params: SingularityParams {
            inner_color: [0.85, 1.60, 1.15, 1.0],
            outer_color: [0.08, 0.85, 0.56, 1.0],
            accent_color: [0.65, 1.45, 1.55, 1.0],
            bg_tint: [0.02, 0.12, 0.10, 1.0],
            disk_tilt_x: 0.34,
            disk_tilt_z: 0.22,
            lensing_strength: 0.37,
            disk_turbulence: 1.40,
            ring_sharpness: 36.0,
            jet_intensity: 0.75,
            particle_speed: 1.40,
            swirl_rate: 1.75,
            particle_size: 1.0,
            disk_density: 1.05,
        },
    },
    SingularityPreset {
        name: "6. Solaris Corona",
        params: SingularityParams {
            inner_color: [1.80, 1.45, 0.85, 1.0],
            outer_color: [1.45, 0.45, 0.05, 1.0],
            accent_color: [1.75, 1.18, 0.62, 1.0],
            bg_tint: [0.12, 0.05, 0.02, 1.0],
            disk_tilt_x: 0.14,
            disk_tilt_z: -0.22,
            lensing_strength: 0.34,
            disk_turbulence: 2.05,
            ring_sharpness: 24.0,
            jet_intensity: 0.15,
            particle_speed: 1.15,
            swirl_rate: 1.50,
            particle_size: 1.2,
            disk_density: 1.25,
        },
    },
    SingularityPreset {
        name: "7. Cryo Void",
        params: SingularityParams {
            inner_color: [1.10, 1.48, 1.68, 1.0],
            outer_color: [0.22, 0.64, 0.92, 1.0],
            accent_color: [1.35, 1.55, 1.70, 1.0],
            bg_tint: [0.02, 0.07, 0.12, 1.0],
            disk_tilt_x: 0.25,
            disk_tilt_z: 0.04,
            lensing_strength: 0.44,
            disk_turbulence: 0.72,
            ring_sharpness: 46.0,
            jet_intensity: 0.05,
            particle_speed: 0.72,
            swirl_rate: 0.95,
            particle_size: 0.82,
            disk_density: 0.88,
        },
    },
    SingularityPreset {
        name: "8. Supernova Remnant",
        params: SingularityParams {
            inner_color: [1.55, 0.88, 0.55, 1.0],
            outer_color: [0.22, 0.92, 1.08, 1.0],
            accent_color: [1.45, 0.48, 0.95, 1.0],
            bg_tint: [0.09, 0.04, 0.12, 1.0],
            disk_tilt_x: 0.36,
            disk_tilt_z: -0.28,
            lensing_strength: 0.39,
            disk_turbulence: 1.70,
            ring_sharpness: 30.0,
            jet_intensity: 0.35,
            particle_speed: 1.30,
            swirl_rate: 1.55,
            particle_size: 1.12,
            disk_density: 1.12,
        },
    },
    SingularityPreset {
        name: "9. Abyssal Monochrome",
        params: SingularityParams {
            inner_color: [1.45, 1.48, 1.55, 1.0],
            outer_color: [0.42, 0.44, 0.50, 1.0],
            accent_color: [1.60, 1.62, 1.68, 1.0],
            bg_tint: [0.03, 0.03, 0.04, 1.0],
            disk_tilt_x: 0.19,
            disk_tilt_z: 0.12,
            lensing_strength: 0.46,
            disk_turbulence: 0.95,
            ring_sharpness: 48.0,
            jet_intensity: 0.0,
            particle_speed: 0.88,
            swirl_rate: 1.15,
            particle_size: 0.85,
            disk_density: 0.92,
        },
    },
    SingularityPreset {
        name: "10. Tachyon Prism",
        params: SingularityParams {
            inner_color: [1.48, 0.96, 1.65, 1.0],
            outer_color: [0.18, 0.95, 1.35, 1.0],
            accent_color: [1.65, 0.58, 0.82, 1.0],
            bg_tint: [0.06, 0.04, 0.15, 1.0],
            disk_tilt_x: 0.27,
            disk_tilt_z: 0.30,
            lensing_strength: 0.41,
            disk_turbulence: 1.48,
            ring_sharpness: 35.0,
            jet_intensity: 0.58,
            particle_speed: 1.45,
            swirl_rate: 1.90,
            particle_size: 1.08,
            disk_density: 1.05,
        },
    },
];

pub fn clamp_preset_index(idx: usize) -> usize {
    idx % PRESETS.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_ten_presets_have_finite_positive_params() {
        assert_eq!(PRESETS.len(), 10);
        for preset in &PRESETS {
            assert!(!preset.name.is_empty());
            assert!(preset.params.lensing_strength > 0.1);
            assert!(preset.params.ring_sharpness > 1.0);
            assert!(preset.params.particle_speed > 0.1);
        }
    }

    #[test]
    fn preset_lerp_endpoints_and_midpoint() {
        let a = PRESETS[0].params;
        let b = PRESETS[1].params;
        let start = a.lerp(b, 0.0);
        let mid = a.lerp(b, 0.5);
        let end = a.lerp(b, 1.0);
        assert!((start.lensing_strength - a.lensing_strength).abs() < 1e-5);
        assert!((end.lensing_strength - b.lensing_strength).abs() < 1e-5);
        let expected_mid = 0.5 * (a.lensing_strength + b.lensing_strength);
        assert!((mid.lensing_strength - expected_mid).abs() < 1e-5);
    }
}
