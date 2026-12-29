(module
  ;; The packed surface, a small read guard, and a padded position buffer.
  (memory (export "memory") 530)
  ;; Accumulate two coordinates with JS-equivalent f64 math then round to f32.
  (func $pair (param $p i32) (param $v v128) (param $factor v128)
    (v128.store64_lane 0 (local.get $p)
      (f32x4.demote_f64x2_zero
        (f64x2.add
          (f64x2.promote_low_f32x4 (v128.load64_zero (local.get $p)))
          (f64x2.mul (f64x2.convert_low_i32x4_s (local.get $v)) (local.get $factor))))))
  (func (export "blend") (param $src i32) (param $dst i32) (param $factor f64)
    (local $i i32) (local $v v128) (local $f v128) (local $p i32)
    (local.set $f (f64x2.splat (local.get $factor)))
    (loop $next
      (local.set $p (i32.add (local.get $dst) (i32.shl (local.get $i) (i32.const 2))))
      (local.set $v (i32x4.extend_low_i16x8_s
        (v128.load8x8_s (i32.add (local.get $src) (local.get $i)))))
      (call $pair (local.get $p) (local.get $v) (local.get $f))
      (call $pair (i32.add (local.get $p) (i32.const 8))
        (i8x16.shuffle 8 9 10 11 12 13 14 15 0 1 2 3 4 5 6 7 (local.get $v) (local.get $v)) (local.get $f))
      (br_if $next (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 4))) (i32.const 53463))))))

