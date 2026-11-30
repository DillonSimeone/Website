use std::time::Instant;

use bevy::prelude::*;
use tower_of_babel::towers::TowerTypeId;
use tower_of_babel::world::{BiomeId, CellType, World, CELL_SIZE};
use tower_of_babel::GameSim;

#[derive(Resource)]
struct SimRes(GameSim);

#[derive(Component)]
struct BookMarker(u32);

#[derive(Component)]
struct TowerMarker(u32);

#[derive(Resource)]
struct SharedAssets {
    cube: Handle<Mesh>,
    book_mat: Handle<StandardMaterial>,
    tower_mat: Handle<StandardMaterial>,
}

fn hex_color(hex: u32) -> Color {
    Color::srgb(
        ((hex >> 16) & 0xff) as f32 / 255.0,
        ((hex >> 8) & 0xff) as f32 / 255.0,
        (hex & 0xff) as f32 / 255.0,
    )
}

fn setup(
    mut commands: Commands,
    mut meshes: ResMut<Assets<Mesh>>,
    mut materials: ResMut<Assets<StandardMaterial>>,
    mut sim: ResMut<SimRes>,
) {
    let cube = meshes.add(Cuboid::new(1.0, 1.0, 1.0));
    let book_mat = materials.add(Color::srgb(0.85, 0.25, 0.22));
    let tower_mat = materials.add(Color::srgb(0.79, 0.57, 0.30));

    // Spawn static starting terrain cells
    for (&(gx, gz), cell) in &sim.0.world.cells {
        let (wx, wz) = World::cell_to_world(gx, gz);
        let h = sim.0.world.get_height_at(wx, wz);
        let color = match cell.cell_type {
            CellType::Path => Color::srgb(0.64, 0.56, 0.44),
            CellType::Heart => Color::srgb(0.62, 0.58, 0.52),
            CellType::Water => Color::srgb(0.24, 0.36, 0.34),
            CellType::Lava => Color::srgb(1.0, 0.38, 0.10),
            CellType::Grass => match cell.biome {
                BiomeId::Plains => Color::srgb(0.34, 0.56, 0.19),
                BiomeId::Mountains => Color::srgb(0.46, 0.54, 0.45),
                BiomeId::Ocean => Color::srgb(0.30, 0.58, 0.30),
                BiomeId::Lava => Color::srgb(0.30, 0.21, 0.20),
                BiomeId::Ruins => Color::srgb(0.44, 0.54, 0.38),
            },
            CellType::Empty => continue,
        };
        let box_h = (h + 2.0).max(0.4);
        commands.spawn((
            Mesh3d(cube.clone()),
            MeshMaterial3d(materials.add(color)),
            Transform::from_xyz(wx, h - box_h * 0.5, wz)
                .with_scale(Vec3::new(CELL_SIZE * 0.96, box_h, CELL_SIZE * 0.96)),
        ));
    }

    // Great Book monolith
    commands.spawn((
        Mesh3d(cube.clone()),
        MeshMaterial3d(materials.add(hex_color(0xd9a64c))),
        Transform::from_xyz(
            sim.0.world.heart_x,
            sim.0.world.great_book.summit_y * 0.5,
            sim.0.world.heart_z,
        )
        .with_scale(Vec3::new(3.2, sim.0.world.great_book.summit_y, 3.2)),
    ));

    // Directional light + camera
    commands.spawn((
        DirectionalLight {
            illuminance: 18_000.0,
            shadows_enabled: true,
            ..default()
        },
        Transform::from_xyz(28.0, 42.0, 22.0).looking_at(Vec3::ZERO, Vec3::Y),
    ));

    commands.spawn((
        Camera3d::default(),
        Transform::from_xyz(20.0, 22.0, 20.0).looking_at(Vec3::new(2.0, 1.0, -2.0), Vec3::Y),
    ));

    commands.insert_resource(SharedAssets {
        cube,
        book_mat,
        tower_mat,
    });

    let count = sim.0.swarm.books.len();
    let s = &mut sim.0;
    s.waves.start_next_wave(false, count, &mut s.rng);
}

fn step_and_sync(
    mut commands: Commands,
    time: Res<Time>,
    keys: Res<ButtonInput<KeyCode>>,
    mut sim: ResMut<SimRes>,
    assets: Res<SharedAssets>,
    mut book_q: Query<(Entity, &BookMarker, &mut Transform), Without<TowerMarker>>,
    tower_q: Query<&TowerMarker>,
) {
    if keys.just_pressed(KeyCode::Space) && sim.0.waves.can_send_early() {
        let count = sim.0.swarm.books.len();
        let s = &mut sim.0;
        s.waves.start_next_wave(true, count, &mut s.rng);
    }

    sim.0.step(time.delta_secs().min(0.05));

    // Sync books
    for (entity, marker, mut tf) in &mut book_q {
        if let Some(b) = sim.0.swarm.books.iter().find(|b| b.id == marker.0) {
            tf.translation = Vec3::new(b.x, b.y, b.z);
            tf.rotation = Quat::from_rotation_y(b.yaw);
        } else {
            commands.entity(entity).despawn();
        }
    }

    for b in &sim.0.swarm.books {
        let exists = book_q.iter().any(|(_, m, _)| m.0 == b.id);
        if !exists {
            commands.spawn((
                BookMarker(b.id),
                Mesh3d(assets.cube.clone()),
                MeshMaterial3d(assets.book_mat.clone()),
                Transform::from_xyz(b.x, b.y, b.z)
                    .with_scale(Vec3::new(b.spec.scale[0], b.spec.scale[1], b.spec.scale[2])),
            ));
        }
    }

    for t in &sim.0.towers.towers {
        if !tower_q.iter().any(|m| m.0 == t.id) {
            commands.spawn((
                TowerMarker(t.id),
                Mesh3d(assets.cube.clone()),
                MeshMaterial3d(assets.tower_mat.clone()),
                Transform::from_xyz(t.wx, t.wy + 1.1, t.wz).with_scale(Vec3::new(1.3, 2.2, 1.3)),
            ));
        }
    }
}

fn run_headless_bench() {
    let mut sim = GameSim::new(1337);
    for (gx, gz) in [(1, 1), (-1, -1), (2, -2)] {
        if sim.world.can_build_at_cell(gx, gz) {
            sim.towers
                .place_tower(&mut sim.world, TowerTypeId::Catalog, gx, gz, None);
        }
    }
    sim.waves.start_next_wave(false, 0, &mut sim.rng);
    for _ in 0..180 {
        sim.step(1.0 / 60.0);
    }

    let mut times_ms = Vec::with_capacity(600);
    for _ in 0..600 {
        let t0 = Instant::now();
        sim.step(1.0 / 60.0);
        times_ms.push(t0.elapsed().as_secs_f64() * 1000.0);
    }
    times_ms.sort_by(|a, b| a.total_cmp(b));
    let avg = times_ms.iter().sum::<f64>() / times_ms.len() as f64;
    let p99 = times_ms[(times_ms.len() * 99) / 100];
    println!(
        "babel_bevy bench: 600 frames | books={} | avg={:.4} ms | p99={:.4} ms",
        sim.swarm.books.len(),
        avg,
        p99
    );
}

fn main() {
    if std::env::args().any(|a| a == "--bench") {
        run_headless_bench();
        return;
    }

    App::new()
        .add_plugins(DefaultPlugins)
        .insert_resource(SimRes(GameSim::new(1337)))
        .add_systems(Startup, setup)
        .add_systems(Update, step_and_sync)
        .run();
}
