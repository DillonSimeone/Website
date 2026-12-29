#include <cassert>
#include "../../../PlatformIO/03_Visuals_Art/WebFastLed/src/PatternVM.h"

int main() {
    PatternVM vm;
    vm.run("h = i/n + t*0.2;\nhsv(h, 1, 1)", 3, 12, 1.25f);
    assert(!vm.useRGB && vm.h == 0.5f && vm.s == 1 && vm.v == 1);
    vm.run("rgb(clamp(-1,0,1), max(0.5,0.2), 2)", 0, 1, 0);
    assert(vm.useRGB && vm.r == 0 && vm.g == 0.5f && vm.b == 1);
    vm.run("hsv(-0.25, 1, 1)", 0, 1, 0);
    assert(!vm.useRGB && vm.h == 0.75f);
    // Unexpected delimiters must terminate, including inside function arguments.
    vm.run("rgb(1, ;", 0, 1, 0);
    vm.run(")", 0, 1, 0);
    vm.run("rgb(0,0,1)", 0, 1, 0);
    assert(vm.useRGB && vm.b == 1);
}
