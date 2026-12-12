# Glossary

Terms as the planner uses them in code and on screen.

| Term | Meaning |
|---|---|
| Run | One continuous traced edge that a light strand follows, such as a roofline or a window outline |
| Wiring order | The order and direction in which runs are chained, as shown by the numbered badges |
| Controller | The WLED board and power supply location on the photo where a chain starts |
| Chain entry | The point where a chain continued from a previous photo enters this photo |
| Jumper | Unlit 3-wire cable from the controller or chain entry to the first run, between runs, or between photos. The jumper totals on screen also include data lines |
| Output | One data pin on a controller and the LEDs it drives; a controller can have several |
| Data line | Cable from the controller to the first run of each output except the first (the first output's data starts at the chain start) |
| Feed point | Where power is injected into the strip, or where a new cord plugs in for plain strings |
| Null pixel | A spare pixel placed mid-output before a long data jump; it takes one number in the LED numbering |
| Skip | WLED's setting that blanks sacrificial pixels at the start of an output; they take no numbers |
| Segment | A WLED range of LEDs with its own effect; the planner makes one per run |
| Scale | Pixels per foot on a photo, set from a known length; accurate only in that length's plane |
