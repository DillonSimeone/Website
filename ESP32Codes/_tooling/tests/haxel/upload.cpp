#include <cassert>
#include <string>
#include "web/PatternUpload.h"

int main() {
    using namespace haxel::web;
    PatternUpload<std::string> upload;
    using Result = UploadResult;
    assert(upload.accept("sample", "A", "abc", 0, 1) == Result::Complete);
    assert(std::string(upload.code()) == "abc");
    assert(upload.accept("next", "B", "x", 0, 2) == Result::Pending);
    assert(upload.accept("next", "B", "y", 1, 2) == Result::Complete);
    assert(std::string(upload.code()) == "xy");
    assert(upload.accept("next", "B", "z", 1, 2) == Result::Rejected);
    assert(upload.accept("a", "", "a", 0, 3) == Result::Pending);
    assert(upload.accept("a", "", "b", 1, 2) == Result::Rejected);
    assert(upload.accept("a", "", "a", 0, 2) == Result::Pending);
    assert(upload.accept("b", "", "b", 1, 2) == Result::Rejected);
    assert(upload.accept("a", "", "a", 0, 3) == Result::Pending);
    assert(upload.accept("a", "", "c", 2, 3) == Result::Rejected);
    assert(upload.accept("a", "", "a", 0, 2) == Result::Pending);
    upload.reset();
    assert(upload.accept("a", "", "b", 1, 2) == Result::Rejected);
    const std::string large(upload.maxBytes, 'a');
    assert(upload.accept("a", "", large.c_str(), 0, 2) == Result::Pending);
    assert(upload.accept("a", "", "!", 1, 2) == Result::Rejected);
    assert(std::string(upload.code()).empty());
    assert(upload.accept("a", "", nullptr, 0, 1) == Result::Rejected);
}
