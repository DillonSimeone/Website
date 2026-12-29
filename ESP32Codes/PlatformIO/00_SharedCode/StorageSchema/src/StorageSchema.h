#pragma once
#include <stdint.h>

namespace storageSchema {

// A missing key is the original layout. Only accept a typed, known version.
// Each store owns its version. A later migration must explicitly handle old layouts.
constexpr const char* key = "schemaVersion";

template<class Object, class Document>
bool accepts(const Document& doc, uint8_t version) {
    if (!doc.template is<Object>()) {
        return false;
    }
    const auto marker = doc[key];
    return marker.isUnbound() ||
        (marker.template is<uint8_t>() && marker.template as<uint8_t>() == version);
}

// Leave a successful handle open for the caller. Close rejected handles before
// any field reads or writes. Read-only sessions never stamp a legacy namespace.
template<class Store>
bool open(Store& store, const char* name, bool readOnly, uint8_t version) {
    if (!store.begin(name, readOnly)) {
        return false;
    }
    if (store.isKey(key)) {
        if (store.getUChar(key, 0) == version) {
            return true;
        }
    } else if (readOnly || store.putUChar(key, version) == sizeof(uint8_t)) {
        return true;
    }
    store.end();
    return false;
}

} // namespace storageSchema
