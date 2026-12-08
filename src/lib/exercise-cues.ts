// Form cues per built-in exercise: what to set up, how one rep moves, and the common mistake. One short sentence each,
// in Ember's voice (see formCues in progress/myo-voice.ts, which stays the fallback for custom exercises).
export interface ExerciseCues { setup: string; rep: string; mistake: string }

export const EXERCISE_CUES: Record<string, ExerciseCues> = {
  // ── Chest ──
  "bb-flat-bench": {
    setup: "Shoulder blades pinned back, feet planted, grip a little wider than your shoulders.",
    rep: "Lower the bar to mid-chest with control, then press up and slightly back.",
    mistake: "Bouncing the bar off your chest. Touch lightly and press.",
  },
  "bb-incline-bench": {
    setup: "Bench at 30 to 45 degrees, shoulder blades back, feet planted.",
    rep: "Lower the bar to your upper chest, then press straight up over your shoulders.",
    mistake: "Setting the bench too steep. Past 45 degrees it turns into a shoulder press.",
  },
  "bb-decline-bench": {
    setup: "Slight decline, legs hooked in, shoulder blades pinned back.",
    rep: "Lower the bar to your lower chest, then press up over your shoulders.",
    mistake: "Letting the bar drift toward your face. Keep it over your lower chest.",
  },
  "bb-close-grip-bench": {
    setup: "Hands about shoulder width apart, shoulder blades back, feet planted.",
    rep: "Lower to your lower chest with elbows close, then press to full lockout.",
    mistake: "Gripping too narrow. Shoulder width is close enough and easier on your wrists.",
  },
  "db-flat-bench": {
    setup: "Kick the dumbbells up from your knees, shoulder blades back, feet planted.",
    rep: "Lower slowly to a deep chest stretch, then press up and slightly in.",
    mistake: "Stopping short at the bottom. Let the dumbbells sink to a full stretch.",
  },
  "db-incline-bench": {
    setup: "Bench at 30 to 45 degrees, dumbbells at your upper chest, shoulders back.",
    rep: "Lower until your chest stretches, then press up and slightly together.",
    mistake: "Clanking the dumbbells at the top. Stop just short and keep tension.",
  },
  "db-decline-bench": {
    setup: "Slight decline, legs hooked in, shoulder blades pinned back.",
    rep: "Lower the dumbbells beside your lower chest, then press up and slightly in.",
    mistake: "Elbows flared straight out. Tuck them a little toward your sides.",
  },
  "machine-chest-press": {
    setup: "Set the seat so the handles line up with your mid-chest. Back flat on the pad.",
    rep: "Press forward smoothly, then let the handles come back to a full stretch.",
    mistake: "Shoulders rolling forward as you press. Keep your chest up and back flat.",
  },
  "cable-fly-mid": {
    setup: "Pulleys at chest height, a staggered stance, a soft bend in your elbows.",
    rep: "Open wide until your chest stretches, then hug your hands together in front.",
    mistake: "Turning it into a press. Keep the elbow bend fixed the whole set.",
  },
  "cable-fly-low-to-high": {
    setup: "Pulleys at the bottom, palms facing forward, a soft bend in your elbows.",
    rep: "Sweep your hands up and in to about chin height, then lower slowly.",
    mistake: "Lifting with your shoulders. Keep them down and let your chest do it.",
  },
  "cable-fly-high-to-low": {
    setup: "Pulleys up high, a small step forward, a soft bend in your elbows.",
    rep: "Sweep your hands down and in to your lower chest, then let them rise slowly.",
    mistake: "Leaning way over to move more weight. Stay tall and go lighter.",
  },
  "db-fly": {
    setup: "Lie flat, dumbbells over your chest, palms facing in, elbows softly bent.",
    rep: "Open your arms slowly to a deep chest stretch, then hug them back up.",
    mistake: "Going too heavy and bending the elbows to press. Keep it a hug.",
  },
  "pec-deck": {
    setup: "Seat set so the handles sit at chest height, back flat on the pad.",
    rep: "Bring the handles together, pause, then let them open to a full stretch.",
    mistake: "Letting the weight stack slam. Control the way back every rep.",
  },
  "push-up": {
    setup: "Hands just wider than your shoulders, body in one straight line.",
    rep: "Lower your chest to the floor, then push the floor away.",
    mistake: "Hips sagging. Squeeze your glutes and keep your body straight.",
  },
  "dips-chest": {
    setup: "Lean your torso forward a little, elbows slightly out, shoulders down.",
    rep: "Lower until your chest stretches, then press up without fully locking out.",
    mistake: "Dropping too deep with shoulders rolled forward. Stop at a firm chest stretch.",
  },

  // ── Shoulders ──
  "bb-ohp": {
    setup: "Bar on your upper chest, grip just outside your shoulders, glutes tight.",
    rep: "Press straight up, move your head through, and lock out over mid-foot.",
    mistake: "Leaning way back to finish the rep. Stay stacked over your hips.",
  },
  "db-ohp": {
    setup: "Dumbbells at shoulder height, palms forward, belly braced.",
    rep: "Press up until your arms are straight, then lower to your shoulders slowly.",
    mistake: "Cutting the bottom short. Lower until the dumbbells reach your shoulders.",
  },
  "db-arnold-press": {
    setup: "Dumbbells in front of your shoulders, palms facing you, elbows forward.",
    rep: "Rotate your palms out as you press up, then reverse it on the way down.",
    mistake: "Rushing the turn. Make the rotation smooth and controlled.",
  },
  "machine-shoulder-press": {
    setup: "Set the seat so the handles start at shoulder height, back on the pad.",
    rep: "Press up smoothly, then lower until your hands reach shoulder height.",
    mistake: "Arching off the pad to push more. Keep your back against it.",
  },
  "landmine-press": {
    setup: "Staggered stance, bar end at your shoulder, belly braced.",
    rep: "Press the bar up and forward until your arm is straight, then lower slowly.",
    mistake: "Twisting your torso to move it. Keep your hips and ribs square.",
  },
  "bb-push-press": {
    setup: "Bar on your upper chest, feet hip width, belly braced.",
    rep: "Dip a few inches at the knees, drive up hard, and press to lockout.",
    mistake: "Dipping too deep like a squat. Keep the dip short and fast.",
  },
  "bb-z-press": {
    setup: "Sit on the floor, legs straight, bar on your upper chest, torso tall.",
    rep: "Press straight overhead, then lower back to your chest with control.",
    mistake: "Rounding your back as you press. Sit tall or widen your legs a little.",
  },
  "db-lateral-raise": {
    setup: "Light dumbbells at your sides, slight lean forward, soft elbows.",
    rep: "Lead with your elbows out to the sides, stop at shoulder height, lower slowly.",
    mistake: "Swinging it up with your body. If you have to swing, go lighter.",
  },
  "cable-lateral-raise": {
    setup: "Low pulley, stand side on, handle in the far hand across your body.",
    rep: "Raise your arm out to shoulder height, then lower slowly across your body.",
    mistake: "Shrugging as you lift. Keep your shoulder down, away from your ear.",
  },
  "machine-lateral-raise": {
    setup: "Seat set so your shoulders line up with the pivot, pads on your outer arms.",
    rep: "Push the pads out to shoulder height, pause, then lower slowly.",
    mistake: "Shrugging the pads up. Drive out with your elbows, not your traps.",
  },
  "db-rear-delt-fly": {
    setup: "Hinge forward with a flat back, light dumbbells hanging under your chest.",
    rep: "Raise your arms out wide with soft elbows, pause, then lower slowly.",
    mistake: "Squeezing your shoulder blades together. Reach out wide instead.",
  },
  "cable-rear-delt-fly": {
    setup: "Pulleys at shoulder height, cables crossed, hands in front of you.",
    rep: "Pull your arms out wide to your sides, pause, then return slowly.",
    mistake: "Bending your elbows into a row. Keep your arms long.",
  },
  "face-pull": {
    setup: "Rope at face height or a little higher, thumbs toward you, step back.",
    rep: "Pull the rope to your face, hands apart, then let it go back slowly.",
    mistake: "Leaning back to move more weight. Stay tall and go lighter.",
  },
  "db-front-raise": {
    setup: "Dumbbells in front of your thighs, soft elbows, stand tall.",
    rep: "Raise to about eye level, pause, then lower slowly.",
    mistake: "Rocking your body to swing the weight. Stay still and go lighter.",
  },
  "cable-front-raise": {
    setup: "Low pulley behind you, handle between your legs, stand tall.",
    rep: "Raise your arm in front to eye level, then lower slowly.",
    mistake: "Leaning back to lift it. Keep your torso still.",
  },
  "db-upright-row": {
    setup: "Dumbbells in front of your thighs, stand tall, shoulders down.",
    rep: "Lead with your elbows out and up to about chest height, then lower slowly.",
    mistake: "Pulling too high. Stop around chest height if your shoulders complain.",
  },
  "cable-upright-row": {
    setup: "Bar or rope on the low pulley, grip about shoulder width, stand tall.",
    rep: "Lead with your elbows up to chest height, then lower with control.",
    mistake: "A very narrow grip. Go about shoulder width to keep your shoulders comfortable.",
  },
  "reverse-pec-deck": {
    setup: "Face the pad, handles at shoulder height, chest against the pad.",
    rep: "Sweep your arms back and wide, pause, then return slowly.",
    mistake: "Pinching your shoulder blades. Reach wide and let your rear delts work.",
  },
  "db-lu-raise": {
    setup: "Very light dumbbells at your sides, thumbs up, stand tall.",
    rep: "Raise your arms out wide and keep going up overhead, then lower slowly.",
    mistake: "Going too heavy. This one needs light weight to reach the top cleanly.",
  },
  "bb-upright-row": {
    setup: "Grip about shoulder width, bar against your thighs, stand tall.",
    rep: "Lead with your elbows up to chest height, bar close, then lower slowly.",
    mistake: "Yanking the bar to your chin with a narrow grip. Widen it and stop lower.",
  },

  // ── Back ──
  "pull-up": {
    setup: "Overhand grip a little wider than your shoulders, start from a dead hang.",
    rep: "Pull your elbows down until your chin clears the bar, then lower all the way.",
    mistake: "Half reps at the bottom. Return to a full hang every rep.",
  },
  "chin-up": {
    setup: "Palms facing you, hands about shoulder width, start from a full hang.",
    rep: "Pull your chest toward the bar, chin over, then lower all the way.",
    mistake: "Kicking your legs to get up. Keep your body still.",
  },
  "lat-pulldown": {
    setup: "Thighs locked under the pad, wide overhand grip, chest up.",
    rep: "Pull the bar to your upper chest, then let your arms rise to a full stretch.",
    mistake: "Leaning way back to yank it. Stay mostly upright and let your lats pull.",
  },
  "close-grip-pulldown": {
    setup: "Close neutral handle, thighs under the pad, slight lean back.",
    rep: "Pull the handle to your upper chest, then reach up to a full stretch.",
    mistake: "Curling it down with your arms. Drive your elbows down to your sides.",
  },
  "single-arm-pulldown": {
    setup: "D-handle overhead, sit or kneel, let your lat stretch at the top.",
    rep: "Pull your elbow down to your side, then let it rise to a full stretch.",
    mistake: "Twisting your torso to finish. Keep your chest facing forward.",
  },
  "straight-arm-pulldown": {
    setup: "High pulley, slight hip hinge, arms long with a soft bend.",
    rep: "Sweep the bar down to your thighs, then let it rise to a full stretch.",
    mistake: "Bending your elbows to push it down. Keep your arms long.",
  },
  "machine-pulldown": {
    setup: "Thigh pad snug, seat set so you get a full stretch at the top.",
    rep: "Pull the handles down to your chest, then let them rise slowly.",
    mistake: "Letting the weight yank you up. Control the way back every rep.",
  },
  "assisted-pull-up": {
    setup: "Pick enough assistance to get clean reps, knees on the pad, full hang.",
    rep: "Pull until your chin clears the handles, then lower slowly to a full stretch.",
    mistake: "Too much assistance. Pick a setting that makes the last reps hard.",
  },
  "bb-bent-row": {
    setup: "Hinge to about 45 degrees, flat back, bar hanging below your shoulders.",
    rep: "Pull the bar to your lower chest, squeeze, then lower to a full stretch.",
    mistake: "Standing up as the set goes on. Keep your torso angle fixed.",
  },
  "bb-pendlay-row": {
    setup: "Back flat and nearly parallel to the floor, bar resting on the floor.",
    rep: "Pull the bar fast to your lower chest, then lower it back to the floor.",
    mistake: "Raising your chest to meet the bar. Your back stays flat and still.",
  },
  "db-row": {
    setup: "One hand and knee on the bench, back flat, dumbbell hanging long.",
    rep: "Pull the dumbbell toward your hip, then lower to a full stretch.",
    mistake: "Twisting your torso to lift it. Keep your shoulders square to the floor.",
  },
  "db-chest-supported-row": {
    setup: "Chest on an incline bench, dumbbells hanging straight down.",
    rep: "Row the dumbbells toward your hips, squeeze, then lower to a full stretch.",
    mistake: "Lifting your chest off the pad. Stay on it and let your back work.",
  },
  "cable-seated-row": {
    setup: "Sit tall, knees soft, a long reach forward to start.",
    rep: "Pull the handle to your lower ribs, squeeze, then reach forward again.",
    mistake: "Rocking back and forth to move the weight. Keep your torso still.",
  },
  "cable-single-arm-row": {
    setup: "Cable at mid height, staggered stance, arm reaching long.",
    rep: "Pull your elbow back toward your hip, then reach forward to a full stretch.",
    mistake: "Rotating your whole body. Let only a small turn happen at the stretch.",
  },
  "machine-seated-row": {
    setup: "Set the chest pad so you reach a full stretch at the front.",
    rep: "Pull the handles to your torso, squeeze your back, then return slowly.",
    mistake: "Peeling off the pad to finish. Keep your chest on it.",
  },
  "t-bar-row": {
    setup: "Straddle the bar, hinge with a flat back, close grip handle.",
    rep: "Pull the handle to your chest, squeeze, then lower to a full stretch.",
    mistake: "Heaving with your hips. Keep your torso angle steady.",
  },
  "inverted-row": {
    setup: "Hang under a bar, body straight from head to heels, heels down.",
    rep: "Pull your chest to the bar, squeeze, then lower until your arms are straight.",
    mistake: "Hips sagging toward the floor. Squeeze your glutes and stay straight.",
  },
  "meadows-row": {
    setup: "Stand side on to the landmine, staggered stance, overhand grip on the bar end.",
    rep: "Pull your elbow up and back toward your hip, then lower to a full stretch.",
    mistake: "Yanking with your lower back. Keep your hips still and your back flat.",
  },
  "seal-row": {
    setup: "Lie face down on a raised bench, arms hanging straight to the bar.",
    rep: "Row the bar up to the bench, squeeze, then lower to a full stretch.",
    mistake: "Lifting your head and chest to finish. Stay flat on the bench.",
  },
  "machine-high-row": {
    setup: "Seat set so you start with arms reaching up and forward, chest on the pad.",
    rep: "Pull the handles down and back toward your upper chest, then return slowly.",
    mistake: "Shrugging as you pull. Keep your shoulders down.",
  },

  // ── Traps ──
  "bb-shrug": {
    setup: "Stand tall, bar at your thighs, grip just outside your hips.",
    rep: "Lift your shoulders straight up to your ears, pause, then lower all the way.",
    mistake: "Rolling your shoulders in circles. Straight up, straight down.",
  },
  "db-shrug": {
    setup: "Stand tall, dumbbells at your sides, arms long.",
    rep: "Shrug straight up toward your ears, hold a beat, then lower fully.",
    mistake: "Bending your elbows to help. Keep your arms straight.",
  },
  "farmer-carry": {
    setup: "Heavy dumbbells at your sides, shoulders down, belly braced.",
    rep: "Walk with short, steady steps, standing tall the whole way.",
    mistake: "Leaning to one side or shrugging. Stay level and tall.",
  },
  "rack-pull": {
    setup: "Bar set at about knee height, flat back, bar close to your legs.",
    rep: "Stand up by driving your hips forward, then lower the bar to the pins.",
    mistake: "Leaning back at the top. Finish standing straight.",
  },

  // ── Biceps ──
  "bb-curl": {
    setup: "Shoulder width grip, elbows at your sides, stand tall.",
    rep: "Curl the bar up without moving your elbows, then lower all the way.",
    mistake: "Swinging your hips to start it. Go lighter and keep your body still.",
  },
  "ez-bar-curl": {
    setup: "Hands on the angled grips, elbows at your sides, stand tall.",
    rep: "Curl up to a full squeeze, then lower until your arms are straight.",
    mistake: "Stopping short at the bottom. Straighten your arms every rep.",
  },
  "db-curl": {
    setup: "Dumbbells at your sides, palms facing in, elbows by your ribs.",
    rep: "Turn your palms up as you curl, squeeze, then lower all the way.",
    mistake: "Elbows drifting forward. Keep them parked at your sides.",
  },
  "db-hammer-curl": {
    setup: "Dumbbells at your sides, palms facing each other, elbows by your ribs.",
    rep: "Curl up keeping your palms facing in, then lower all the way.",
    mistake: "Swinging the weight up. Slow it down and keep your elbows still.",
  },
  "db-incline-curl": {
    setup: "Bench at 45 to 60 degrees, arms hanging straight down behind you.",
    rep: "Curl up without moving your elbows, then lower to a full stretch.",
    mistake: "Elbows swinging forward. Let your arms stay hanging back.",
  },
  "cable-curl": {
    setup: "Low pulley, bar or handle, elbows at your sides, a step back.",
    rep: "Curl up to a full squeeze, then lower until your arms are straight.",
    mistake: "Leaning back to finish. Stand tall and let your arms work.",
  },
  "cable-bayesian-curl": {
    setup: "Face away from a low pulley, arm reaching back behind your body.",
    rep: "Curl your hand toward your shoulder, then let it go back to a full stretch.",
    mistake: "Letting your elbow drift forward. Keep it slightly behind your body.",
  },
  "preacher-curl": {
    setup: "Armpits snug on the pad, arms flat against it, shoulder width grip.",
    rep: "Curl up to a squeeze, then lower slowly until your arms are almost straight.",
    mistake: "Dropping fast at the bottom. Slow down the last few inches.",
  },
  "db-preacher-curl": {
    setup: "One arm flat on the preacher pad, armpit snug against the top.",
    rep: "Curl up to a squeeze, then lower slowly to a full stretch.",
    mistake: "Lifting your elbow off the pad. Keep your arm pressed down.",
  },
  "machine-curl": {
    setup: "Seat set so your elbows line up with the pivot, arms flat on the pad.",
    rep: "Curl to a full squeeze, then lower slowly to a full stretch.",
    mistake: "Lifting your elbows off the pad. Keep them down.",
  },
  "db-concentration-curl": {
    setup: "Sit, elbow braced against your inner thigh, arm hanging straight.",
    rep: "Curl up slowly to a squeeze, then lower until your arm is straight.",
    mistake: "Using your shoulder to lift. Only your forearm should move.",
  },
  "cable-rope-hammer-curl": {
    setup: "Rope on the low pulley, palms facing in, elbows at your sides.",
    rep: "Curl up and pull the rope ends apart at the top, then lower all the way.",
    mistake: "Elbows drifting forward. Keep them pinned to your sides.",
  },
  "spider-curl": {
    setup: "Chest on an incline bench, arms hanging straight down in front.",
    rep: "Curl up to a hard squeeze, then lower until your arms are straight.",
    mistake: "Swinging your elbows back. Keep your upper arms pointing at the floor.",
  },

  // ── Triceps ──
  "cable-pushdown": {
    setup: "High pulley, bar at chest height, elbows tucked at your sides.",
    rep: "Push down until your arms are straight, then let the bar rise slowly.",
    mistake: "Leaning over to push with your body. Stand tall and keep elbows still.",
  },
  "cable-rope-pushdown": {
    setup: "Rope on the high pulley, elbows tucked at your sides.",
    rep: "Push down and spread the rope at the bottom, then let it rise slowly.",
    mistake: "Elbows drifting forward as the rope comes up. Keep them pinned.",
  },
  "cable-overhead-ext": {
    setup: "Face away from the pulley, rope behind your head, elbows pointing forward.",
    rep: "Straighten your arms overhead, then bend back to a deep stretch.",
    mistake: "Elbows flaring wide. Keep them close and pointing forward.",
  },
  "db-overhead-ext": {
    setup: "Hold one dumbbell overhead with both hands, ribs down.",
    rep: "Lower it behind your head to a deep stretch, then straighten your arms.",
    mistake: "Arching your lower back. Brace your belly and keep your ribs down.",
  },
  "db-kickback": {
    setup: "Hinge forward, upper arm pinned to your side, parallel to the floor.",
    rep: "Straighten your arm back fully, squeeze, then bend back slowly.",
    mistake: "Letting your upper arm drop. Keep it level with your torso.",
  },
  "bb-skull-crusher": {
    setup: "Lie flat, EZ-bar over your shoulders, arms angled slightly back.",
    rep: "Bend your elbows to lower the bar behind your head, then straighten.",
    mistake: "Elbows flaring out wide. Keep them pointing at the ceiling.",
  },
  "dips-tricep": {
    setup: "Torso upright, elbows close to your sides, shoulders down.",
    rep: "Lower until your elbows bend to about 90 degrees, then press to lockout.",
    mistake: "Shoulders rolling forward at the bottom. Stay upright and stop at 90.",
  },
  "db-jm-press": {
    setup: "Lie flat, dumbbells over your chest, palms facing in, elbows forward.",
    rep: "Lower the dumbbells toward your chin with elbows forward, then press up.",
    mistake: "Flaring your elbows out. Keep them pointing toward your feet.",
  },
  "machine-tricep-ext": {
    setup: "Seat set so your elbows line up with the pivot, arms on the pad.",
    rep: "Straighten your arms fully, squeeze, then bend back slowly.",
    mistake: "Lifting your elbows off the pad. Keep them planted.",
  },
  "bodyweight-tricep-ext": {
    setup: "Hands on a bar at about waist height, body straight, arms locked.",
    rep: "Bend your elbows to lower your head toward the bar, then push back.",
    mistake: "Hips sagging. Keep your body in one straight line.",
  },

  // ── Quads ──
  "bb-back-squat": {
    setup: "Bar on your upper back, feet about shoulder width, big breath and brace.",
    rep: "Sit down between your heels to at least parallel, then drive the floor away.",
    mistake: "Knees caving in on the way up. Push them out over your toes.",
  },
  "bb-front-squat": {
    setup: "Bar on the front of your shoulders, elbows high, belly braced.",
    rep: "Sit straight down to full depth, chest up, then drive up.",
    mistake: "Elbows dropping so the bar rolls forward. Keep them high.",
  },
  "bb-hack-squat": {
    setup: "Bar behind your legs, flat back, feet about hip width.",
    rep: "Squat down to grab and lift the bar, keeping your chest up, then lower.",
    mistake: "Rounding your back at the bottom. Keep your chest up and back flat.",
  },
  "leg-press": {
    setup: "Feet shoulder width in the middle of the platform, back flat on the pad.",
    rep: "Lower until your knees bend deeply, then press up without locking out.",
    mistake: "Lower back rounding off the pad. Stop just before it lifts.",
  },
  "machine-hack-squat": {
    setup: "Shoulders under the pads, back flat, feet low on the platform.",
    rep: "Sink deep to a full quad stretch, then drive up through your whole foot.",
    mistake: "Cutting the depth short. Go as deep as you can with heels down.",
  },
  "leg-extension": {
    setup: "Knee lined up with the pivot, pad just above your ankles, sit back.",
    rep: "Straighten your legs, squeeze your quads at the top, lower with control.",
    mistake: "Kicking the weight up fast. Smooth up, slower down.",
  },
  "db-goblet-squat": {
    setup: "Hold the dumbbell at your chest, feet a bit wider than your shoulders.",
    rep: "Sit down between your knees with your chest up, then stand up.",
    mistake: "Letting the dumbbell pull you forward. Keep it tight to your chest.",
  },
  "db-bulgarian-split-squat": {
    setup: "Rear foot on a bench, front foot far enough out to stay flat.",
    rep: "Drop your back knee toward the floor, then push up through your front foot.",
    mistake: "Front heel lifting. Move your front foot further out.",
  },
  "bb-lunges": {
    setup: "Bar on your upper back, stand tall, belly braced.",
    rep: "Step forward, drop your back knee toward the floor, then push back up.",
    mistake: "Front knee caving in. Keep it in line with your toes.",
  },
  "db-lunges": {
    setup: "Dumbbells at your sides, stand tall, eyes forward.",
    rep: "Step forward, lower your back knee toward the floor, then step through.",
    mistake: "Short choppy steps. Take a long enough step to keep your front heel down.",
  },
  "smith-squat": {
    setup: "Bar on your upper back, feet a little in front of the bar.",
    rep: "Sit down to at least parallel, then drive up through your whole foot.",
    mistake: "Feet set right under the bar. Step them forward a little.",
  },
  "sissy-squat": {
    setup: "Hold onto something for balance, heels raised, body in a straight line.",
    rep: "Lean back as your knees travel forward, then drive back up with your quads.",
    mistake: "Bending at the hips. Keep a straight line from knees to shoulders.",
  },
  "pendulum-squat": {
    setup: "Shoulders under the pads, back flat, feet set in the middle of the platform.",
    rep: "Sink deep to a full quad stretch, then drive up without locking out.",
    mistake: "Bouncing out of the bottom. Control the stretch every rep.",
  },
  "single-leg-press": {
    setup: "One foot in the middle of the platform, back flat on the pad.",
    rep: "Lower slowly until your knee bends deeply, then press up.",
    mistake: "Hips lifting or twisting. Keep both hips on the pad.",
  },
  "db-step-up": {
    setup: "Dumbbells at your sides, whole front foot on a box or bench.",
    rep: "Drive up through your front foot to stand tall, then lower slowly.",
    mistake: "Pushing off the back foot. Let the front leg do the work.",
  },

  // ── Hamstrings ──
  "bb-rdl": {
    setup: "Stand tall with the bar at your thighs, knees soft, back flat.",
    rep: "Push your hips back, slide the bar down your legs to a deep stretch, stand up.",
    mistake: "Rounding your back to reach lower. Stop where your back stays flat.",
  },
  "db-rdl": {
    setup: "Dumbbells in front of your thighs, knees soft, back flat.",
    rep: "Push your hips back until your hamstrings stretch, then drive your hips forward.",
    mistake: "Dumbbells drifting away from your legs. Keep them close.",
  },
  "db-single-leg-rdl": {
    setup: "Stand on one leg, knee soft, dumbbell in the opposite hand.",
    rep: "Hinge forward as your back leg floats behind you, then stand back up.",
    mistake: "Hips opening to the side. Keep them square to the floor.",
  },
  "lying-leg-curl": {
    setup: "Lie face down, knees just off the pad edge, pad above your heels.",
    rep: "Curl your heels toward you, squeeze, then lower slowly to a full stretch.",
    mistake: "Hips popping up to help. Lighter weight, hips stay down.",
  },
  "seated-leg-curl": {
    setup: "Knees lined up with the pivot, thigh pad locked down snug.",
    rep: "Curl your heels under you, squeeze, then let them rise to a full stretch.",
    mistake: "A loose thigh pad. Snug it down so your hips stay put.",
  },
  "bb-stiff-leg-deadlift": {
    setup: "Feet hip width, knees almost straight, back flat.",
    rep: "Hinge at the hips and lower the bar to a big stretch, then drive hips forward.",
    mistake: "Rounding your back at the bottom. Stop where your back stays flat.",
  },
  "nordic-curl": {
    setup: "Kneel on a pad with your ankles anchored, body straight from knees up.",
    rep: "Lower yourself forward as slowly as you can, then push back up with your hands.",
    mistake: "Bending at the hips. Keep a straight line from knees to shoulders.",
  },
  "bb-good-morning": {
    setup: "Bar on your upper back, knees soft, belly braced.",
    rep: "Push your hips back until your hamstrings stretch, then drive them forward.",
    mistake: "Going too heavy and rounding. Keep it light and your back flat.",
  },
  "cable-pull-through": {
    setup: "Face away from a low pulley, rope between your legs, step forward.",
    rep: "Push your hips back to a stretch, then drive them forward to stand tall.",
    mistake: "Squatting it instead of hinging. Your hips go back, not down.",
  },
  "machine-glute-ham-raise": {
    setup: "Feet locked in, knees just behind the pad, body straight.",
    rep: "Lower your torso forward slowly, then curl back up with your hamstrings.",
    mistake: "Bending at the hips to cheat up. Keep your body straight.",
  },

  // ── Glutes ──
  "bb-hip-thrust": {
    setup: "Upper back on the bench, padded bar over your hips, feet flat.",
    rep: "Drive through your heels and squeeze your glutes hard at the top. Pause.",
    mistake: "Arching your lower back to finish. Lock out with your glutes.",
  },
  "db-hip-thrust": {
    setup: "Upper back on the bench, dumbbell on your hips, feet flat, chin tucked.",
    rep: "Drive your hips up to full extension, hold a beat, then lower slowly.",
    mistake: "Feet too far out. Set them so your shins are vertical at the top.",
  },
  "cable-kickback": {
    setup: "Ankle strap on a low pulley, hold the frame, slight forward lean.",
    rep: "Kick your leg straight back, squeeze your glute, then return slowly.",
    mistake: "Arching your lower back to go further. Stop where your glute finishes.",
  },
  "machine-hip-thrust": {
    setup: "Set the pad over your hips and your upper back on the backrest.",
    rep: "Drive your hips up to full extension, squeeze, then lower slowly.",
    mistake: "Pushing through your toes. Drive through your heels.",
  },
  "bb-sumo-deadlift": {
    setup: "Wide stance, toes out, grip inside your knees, back flat.",
    rep: "Push the floor apart with your feet and stand up tall, then lower with control.",
    mistake: "Hips shooting up first. Keep your chest up as you leave the floor.",
  },
  "glute-bridge": {
    setup: "Lie on your back, knees bent, feet flat near your hips.",
    rep: "Drive your hips up, squeeze your glutes at the top, then lower slowly.",
    mistake: "Arching your lower back at the top. Ribs down, finish with your glutes.",
  },
  "db-sumo-squat": {
    setup: "Wide stance, toes out, one dumbbell hanging between your legs.",
    rep: "Sit straight down with your knees out, then drive up through your heels.",
    mistake: "Knees caving in. Push them out over your toes.",
  },
  "machine-abduction": {
    setup: "Sit tall in the machine, pads on your outer thighs.",
    rep: "Press your legs apart, pause at the widest point, then return slowly.",
    mistake: "Letting the stack slam on the way back. Control it every rep.",
  },
  "machine-cable-kickback": {
    setup: "Ankle strap on a low pulley, hold on, lean forward slightly.",
    rep: "Kick your leg straight back, squeeze your glute, then return slowly.",
    mistake: "Swinging your leg with momentum. Slow it down and pause at the back.",
  },
  "back-extension": {
    setup: "Pad just below your hips, feet locked in, body straight.",
    rep: "Lower your torso slowly, then rise until your body is straight again.",
    mistake: "Arching past straight at the top. Stop in a straight line.",
  },
  "bb-conventional-deadlift": {
    setup: "Feet hip width, bar over mid-foot, grip just outside your knees, back flat.",
    rep: "Push the floor away and stand up tall, then lower the bar close to your legs.",
    mistake: "Bar drifting away from your legs. Keep it close the whole way.",
  },

  // ── Calves ──
  "machine-standing-calf-raise": {
    setup: "Shoulders under the pads, balls of your feet on the edge, knees soft.",
    rep: "Sink into a deep stretch, pause, then rise as high as you can.",
    mistake: "Bouncing at the bottom. Pause in the stretch every rep.",
  },
  "machine-seated-calf-raise": {
    setup: "Pad snug on your lower thighs, balls of your feet on the edge.",
    rep: "Lower your heels to a deep stretch, pause, then rise as high as you can.",
    mistake: "Short bouncy reps. Use the full range and pause at the bottom.",
  },
  "smith-calf-raise": {
    setup: "Bar on your upper back, balls of your feet on a plate or step.",
    rep: "Lower your heels to a deep stretch, pause, then rise to your toes.",
    mistake: "Bending your knees to help. Keep your legs straight.",
  },
  "leg-press-calf-raise": {
    setup: "Balls of your feet on the bottom edge of the platform, legs nearly straight.",
    rep: "Let the platform push your toes back to a stretch, then press through your toes.",
    mistake: "Bending your knees to move it. Keep your legs straight.",
  },
  "db-single-leg-calf-raise": {
    setup: "Stand on one foot on a step, dumbbell in that hand, hold on with the other.",
    rep: "Lower your heel to a deep stretch, pause, then rise as high as you can.",
    mistake: "Rushing the bottom. Pause in the stretch every rep.",
  },
  "bodyweight-calf-raise": {
    setup: "Balls of your feet on a step, hold on for balance.",
    rep: "Lower slowly to a deep stretch, then rise as high as you can.",
    mistake: "Doing it on flat ground. A step gives you the stretch.",
  },
  "donkey-calf-raise": {
    setup: "Hinge at the hips on the machine, balls of your feet on the edge.",
    rep: "Sink your heels to a deep stretch, pause, then rise as high as you can.",
    mistake: "Bending your knees to push. Keep your legs almost straight.",
  },

  // ── Abs ──
  "cable-crunch": {
    setup: "Kneel facing the high pulley, rope held beside your head.",
    rep: "Curl your ribs toward your hips, squeeze, then rise back slowly.",
    mistake: "Sitting back on your heels to pull. Keep your hips still.",
  },
  "hanging-leg-raise": {
    setup: "Hang from a bar, shoulders engaged, legs still.",
    rep: "Raise your legs and curl your hips up, then lower slowly.",
    mistake: "Swinging to get your legs up. Pause at the bottom of every rep.",
  },
  "ab-wheel-rollout": {
    setup: "Kneel, hands on the wheel under your shoulders, belly braced.",
    rep: "Roll out as far as you can with a flat back, then pull back with your abs.",
    mistake: "Lower back sagging. Only go out as far as you can stay braced.",
  },
  "machine-crunch": {
    setup: "Seat set so the pads sit at your chest or shoulders.",
    rep: "Curl your ribs toward your hips, squeeze, then return slowly.",
    mistake: "Pushing with your arms. Let your abs do the moving.",
  },
  "decline-crunch": {
    setup: "Lie on a decline bench, feet hooked under the pads.",
    rep: "Curl your ribs toward your hips, then lower slowly without resting.",
    mistake: "Pulling on your neck. Keep your hands light.",
  },
  plank: {
    setup: "Forearms under your shoulders, body in one straight line.",
    rep: "Squeeze your glutes, brace your belly, and breathe steadily.",
    mistake: "Hips sagging or piking up. Hold a straight line.",
  },
  "pallof-press": {
    setup: "Stand side on to the cable, handle at your chest, feet hip width.",
    rep: "Press the handle straight out, hold, then bring it back to your chest.",
    mistake: "Letting the cable twist you. Stay square and braced.",
  },
  "db-side-bend": {
    setup: "Stand tall, dumbbell in one hand, other hand on your hip.",
    rep: "Lean slowly toward the dumbbell, then pull back up past straight.",
    mistake: "Leaning forward or back. Stay in one flat plane.",
  },
  "dead-bug": {
    setup: "Lie on your back, arms up, knees bent over your hips, lower back down.",
    rep: "Lower the opposite arm and leg slowly, then return and switch sides.",
    mistake: "Lower back lifting off the floor. Only go as far as it stays down.",
  },
  "russian-twist": {
    setup: "Sit with knees bent, lean back slightly, chest up.",
    rep: "Rotate your torso side to side, moving from your ribs.",
    mistake: "Just moving your arms. Turn your whole torso.",
  },
};
