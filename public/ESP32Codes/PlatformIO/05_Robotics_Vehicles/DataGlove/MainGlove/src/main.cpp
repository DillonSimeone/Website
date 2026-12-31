#include <GloveIO.h>

static glove::Hand hand;

void setup() {
    hand.begin();
}

void loop() {
    hand.sample(millis(), true);
}
