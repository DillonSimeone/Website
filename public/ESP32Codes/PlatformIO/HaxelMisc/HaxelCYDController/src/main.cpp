#include "Controller.h"

Controller controller;

void setup() {
    controller.begin();
}

void loop() {
    controller.refresh();
    controller.pollTouch();
    delay(20);
}
